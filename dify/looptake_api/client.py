"""The Looptake REST API: https://looptake.com/developers/docs."""

import time
import uuid
from typing import Any
from urllib.parse import urlsplit

import requests

CLOUD_URL = "https://looptake.com/api/v1"
ATTEMPTS = 3
TIMEOUT_SECONDS = 60
# The API can ask for a longer pause than this. Then the tool fails with the words of the API.
LONGEST_PAUSE_SECONDS = 60


class LooptakeError(Exception):
    """A text for the person who runs the tool. It never has the API key."""


class Client:
    def __init__(self, credentials: dict[str, Any]):
        key = str(credentials.get("api_key") or "").strip()
        if not key:
            raise LooptakeError("Enter an API key. Make one in Looptake under Settings, Developers.")
        self._url = str(credentials.get("api_url") or "").strip().rstrip("/") or CLOUD_URL
        if urlsplit(self._url).scheme not in ("http", "https"):
            raise LooptakeError("The API URL must start with https:// or http://.")
        self._headers = {"Authorization": f"Bearer {key}", "Accept": "application/json"}

    def get(self, path: str) -> Any:
        return self._call("GET", path)

    def post(self, path: str, body: dict[str, Any]) -> Any:
        return self._call("POST", path, body)

    def _call(self, method: str, path: str, body: dict[str, Any] | None = None) -> Any:
        # The key is the same for each attempt, so that a repeat never starts or bills a second job.
        headers = {**self._headers, **({"Idempotency-Key": str(uuid.uuid4())} if body is not None else {})}
        for attempt in range(ATTEMPTS):
            last = attempt == ATTEMPTS - 1
            pause = 2**attempt
            try:
                response = requests.request(
                    method, self._url + path, json=body, headers=headers, timeout=TIMEOUT_SECONDS, allow_redirects=False
                )
            except requests.RequestException as error:
                if last:
                    raise LooptakeError(
                        f"{self._url} did not answer ({type(error).__name__}). Check the API URL."
                    ) from None
            else:
                answer = _json(response)
                if response.ok and "data" in answer:
                    return answer["data"]
                wait = response.headers.get("Retry-After", "")
                pause = max(pause, int(wait) if wait.isdigit() else 0)
                busy = response.status_code == 429 or response.status_code >= 500
                if not busy or last or pause > LONGEST_PAUSE_SECONDS:
                    raise LooptakeError(_explain(response.status_code, answer))
            time.sleep(pause)
        raise AssertionError("each attempt returns, raises or repeats")


def _json(response: requests.Response) -> dict[str, Any]:
    try:
        answer = response.json()
    except ValueError:
        return {}
    return answer if isinstance(answer, dict) else {}


def _explain(status: int, answer: dict[str, Any]) -> str:
    if status == 401:
        return "The API key is not valid. Make a key in Looptake under Settings, Developers."
    if message := (answer.get("error") or {}).get("message"):
        return str(message)
    if status < 400:
        return "The API URL did not answer as Looptake does. It must end in /api/v1."
    return f"Looptake did not answer correctly (status {status}). Check the API URL, or try again later."


def filled(values: dict[str, Any]) -> dict[str, Any]:
    """Leaves out the parameters that a person or a model left empty."""
    cleaned = {key: value.strip() if isinstance(value, str) else value for key, value in values.items()}
    return {key: value for key, value in cleaned.items() if value not in (None, "", [], {})}


def urls(value: Any) -> list[str]:
    """The URLs in a text, with commas, spaces or new lines between them."""
    return str(value or "").replace(",", " ").split()
