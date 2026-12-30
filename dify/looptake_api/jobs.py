"""The work that Looptake does in the background: generations, app runs and productions."""

import mimetypes
import time
from collections.abc import Generator
from pathlib import PurePosixPath
from typing import Any
from urllib.parse import quote, urlsplit

import requests
from dify_plugin import Tool
from dify_plugin.entities.tool import ToolInvokeMessage

from looptake_api.client import TIMEOUT_SECONDS, Client, LooptakeError

Messages = Generator[ToolInvokeMessage, None, None]
State = dict[str, Any]

PATHS = {"generation": "/lab/runs", "app_run": "/lab/chains", "production": "/productions"}
OPEN = ("queued", "running")
DONE = ("succeeded", "done", "published")
FIRST_PAUSE_SECONDS = 2.0
LONGEST_PAUSE_SECONDS = 10.0
# Dify refuses a larger file from a tool. The URL still goes out.
LARGEST_FILE_BYTES = 30 * 1024 * 1024


def start(tool: Tool, kind: str, path: str, body: State, wait: Any) -> Messages:
    """Starts work, waits for it and gives its files."""
    client = Client(tool.runtime.credentials)
    yield from _finish(tool, client, kind, client.post(path, body), wait)


def read(tool: Tool, kind: str, work_id: Any, wait: Any) -> Messages:
    """Reads work that an earlier tool started, and can wait for it."""
    if kind not in PATHS:
        raise LooptakeError(f"Type must be one of {', '.join(PATHS)}.")
    client = Client(tool.runtime.credentials)
    yield from _finish(
        tool, client, kind, client.get(f"{PATHS[kind]}/{quote(str(work_id or '').strip(), safe='')}"), wait
    )


def _finish(tool: Tool, client: Client, kind: str, state: State, wait: Any) -> Messages:
    """Waits up to `wait` seconds. 0 reads the state once."""
    seconds = int(wait or 0)
    deadline = time.monotonic() + seconds
    pause = FIRST_PAUSE_SECONDS
    while state["status"] in OPEN and (left := deadline - time.monotonic()) > 0:
        time.sleep(min(pause, left))
        pause = min(pause * 1.5, LONGEST_PAUSE_SECONDS)
        state = client.get(f"{PATHS[kind]}/{state['id']}")
    name = f"The {kind.replace('_', ' ')} {state['id']}"
    if state["status"] == "failed":
        raise LooptakeError(f"{name} failed: {_failure(kind, state) or 'Looptake gave no reason.'}")
    if state["status"] in OPEN and seconds:
        raise LooptakeError(
            f"{name} is not ready after {seconds} seconds. It goes on in Looptake. "
            f"Read it later with Get a result, type {kind}."
        )
    files = _files(client, kind, state) if state["status"] in DONE else []
    result = {"id": state["id"], "type": kind, "status": state["status"], "url": files[0]["url"] if files else ""}
    for key, value in result.items():
        yield tool.create_variable_message(key, value)
    yield tool.create_json_message({**result, "stage": _open_stage(state).get("stage"), "files": files})
    media = [file["url"] for file in files if file["kind"] != "subtitles"]
    for number, url in enumerate(media, 1):
        yield from _attach(tool, url, f"looptake-{state['id'][:8]}-{number}")


def _failure(kind: str, state: State) -> str | None:
    if kind == "generation":
        return next((item["error"] for item in state["items"] if item.get("error")), None)
    return state.get("error") if kind == "app_run" else _open_stage(state).get("error")


def _open_stage(state: State) -> State:
    """The stage where a production is or stopped. Other work has no stages."""
    return next((s for s in state.get("stages", []) if s["status"] in (*OPEN, "approval", "failed")), {})


def _files(client: Client, kind: str, state: State) -> list[State]:
    if kind == "generation":
        return [output for item in state["items"] for output in item["outputs"]]
    if kind == "app_run":
        # A step that no other step works on made a result of the app.
        used = {number for step in state["steps"] for number in step["from"]}
        last = [step["runId"] for step in state["steps"] if step["runId"] and step["number"] not in used]
        return [file for run_id in last for file in _files(client, "generation", client.get(f"/lab/runs/{run_id}"))]
    export = client.get(f"/productions/{state['id']}/export")
    named = {"video": export["videoUrl"], "image": export["posterUrl"], "subtitles": export["srtUrl"]}
    return [{"url": url, "kind": name} for name, url in named.items() if url]


def _attach(tool: Tool, url: str, name: str) -> Messages:
    """Gives Dify its own copy, because the URL can expire. The URL is enough when that fails."""
    try:
        with requests.get(url, stream=True, timeout=TIMEOUT_SECONDS) as response:
            size = int(response.headers.get("Content-Length") or 0)
            if not response.ok or not 0 < size <= LARGEST_FILE_BYTES:
                return
            data = response.content
    except requests.RequestException:
        return
    path = urlsplit(url).path
    mime = mimetypes.guess_type(path)[0] or response.headers.get("Content-Type", "application/octet-stream")
    yield tool.create_blob_message(data, meta={"mime_type": mime, "filename": name + PurePosixPath(path).suffix})
