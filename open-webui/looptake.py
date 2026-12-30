"""
title: Looptake: AI video, images and speech
author: Looptake
author_url: https://looptake.com/integrations/open-webui
git_url: https://github.com/loruorg/looptake-integrations
description: Make videos, images, speech and whole productions in the chat with Looptake, the open-source AI video studio. Works with your own server or with Looptake Cloud.
version: 1.0.0
license: MIT
required_open_webui_version: 0.6.0
"""

import asyncio
import html
import json
import time
import uuid
from typing import Any, Awaitable, Callable, Literal, Optional

import httpx
from fastapi.responses import HTMLResponse
from pydantic import BaseModel, Field

Emitter = Optional[Callable[[dict], Awaitable[None]]]
Shown = tuple[HTMLResponse, dict]

CLOUD_URL = "https://looptake.com/api/v1"
ATTEMPTS = 3
FIRST_PAUSE = 2.0
LONGEST_PAUSE = 10.0

PAGE = """<!doctype html>
<meta charset="utf-8">
<style>
  body {{ margin: 0; font: 14px system-ui, sans-serif; color: #18181b; }}
  @media (prefers-color-scheme: dark) {{ body {{ color: #f4f4f5; }} }}
  main {{ display: flex; flex-wrap: wrap; gap: 12px; }}
  video, img {{ max-width: 100%; max-height: 70vh; border-radius: 12px; display: block; }}
  audio {{ width: min(100%, 420px); }}
</style>
<main>{media}</main>
<script>
  const report = () => parent.postMessage({{ type: 'iframe:height', height: document.documentElement.scrollHeight }}, '*');
  addEventListener('load', report);
  document.querySelectorAll('video, img').forEach((item) => ['load', 'loadedmetadata'].forEach((name) => item.addEventListener(name, report)));
  new ResizeObserver(report).observe(document.body);
</script>"""

TAGS = {
    "video": '<video controls playsinline src="{url}"></video>',
    "image": '<a href="{url}" target="_blank" rel="noopener"><img alt="{alt}" src="{url}"></a>',
    "audio": '<audio controls src="{url}"></audio>',
}


class LooptakeError(Exception):
    """A text that the model can act on or show. It never has the API key."""


class Tools:
    class Valves(BaseModel):
        api_url: str = Field(
            CLOUD_URL,
            description="Keep it for Looptake Cloud. For your own server: its address and /api/v1, such as https://studio.example.com/api/v1",
        )
        api_key: str = Field(
            "",
            description="A key from Looptake: Settings, Developers. It needs generations:read and generations:write. Empty when each user enters their own.",
            json_schema_extra={"input": {"type": "password"}},
        )
        image_model: str = Field("", description="A model ID for images. Empty takes the default of your Looptake.")
        video_model: str = Field("", description="A model ID for videos. Empty takes the default of your Looptake.")
        speech_model: str = Field("", description="A model ID for speech. Empty takes the default of your Looptake.")
        draft: bool = Field(False, description="Make everything in the lowest and cheapest quality")
        max_wait_minutes: int = Field(15, ge=1, le=60, description="How long the chat waits for one result")

    class UserValves(BaseModel):
        api_key: str = Field(
            "",
            description="Your own Looptake key. Empty takes the key of the admin.",
            json_schema_extra={"input": {"type": "password"}},
        )

    def __init__(self):
        self.valves = self.Valves()

    async def generate_image(
        self,
        prompt: str,
        aspect_ratio: Literal["1:1", "16:9", "9:16", "4:3", "3:4"] = "1:1",
        count: int = 1,
        reference_urls: Optional[list[str]] = None,
        __user__: Optional[dict] = None,
        __event_emitter__: Emitter = None,
    ) -> Any:
        """
        Makes images from a text with Looptake and shows them in the chat.
        :param prompt: What the image shows: subject, place, light and style.
        :param aspect_ratio: The frame of the image.
        :param count: How many images, 1 to 4.
        :param reference_urls: Public URLs of pictures to keep, such as a face or a product.
        """
        body: dict[str, Any] = {"prompt": prompt, "aspectRatio": aspect_ratio, "count": max(1, min(count, 4))}
        if reference_urls:
            body["references"] = reference_urls
        return await self._generate("image", self.valves.image_model, body, __user__, __event_emitter__)

    async def generate_video(
        self,
        prompt: str,
        seconds: int = 5,
        aspect_ratio: Literal["16:9", "9:16", "1:1"] = "16:9",
        first_frame_url: str = "",
        __user__: Optional[dict] = None,
        __event_emitter__: Emitter = None,
    ) -> Any:
        """
        Makes one video clip with Looptake and shows it in the chat. It takes one to five minutes.
        For a video with several scenes, use make_production.
        :param prompt: What happens in the clip, with the camera move and the sound.
        :param seconds: The length of the clip, usually 4 to 10.
        :param aspect_ratio: The frame of the clip. 9:16 is for phones.
        :param first_frame_url: The public URL of a picture that the clip starts on, such as an image made before.
        """
        body: dict[str, Any] = {"prompt": prompt, "seconds": seconds, "aspectRatio": aspect_ratio}
        if first_frame_url:
            body["firstFrame"] = first_frame_url
        return await self._generate("video", self.valves.video_model, body, __user__, __event_emitter__)

    async def generate_speech(
        self,
        text: str,
        voice: str = "",
        __user__: Optional[dict] = None,
        __event_emitter__: Emitter = None,
    ) -> Any:
        """
        Speaks a text with Looptake and shows a player in the chat.
        :param text: The words to speak.
        :param voice: A voice ID of the speech model. Leave it empty for the default voice.
        """
        body = {"prompt": text, **({"voice": voice} if voice else {})}
        return await self._generate("speech", self.valves.speech_model, body, __user__, __event_emitter__)

    async def make_production(
        self,
        title: str,
        idea: str,
        template: Literal[
            "explainer",
            "ugc-ad",
            "product-film",
            "micro-drama",
            "music-video",
            "trailer",
            "character-skit",
            "faceless-story",
        ] = "explainer",
        seconds: int = 30,
        __user__: Optional[dict] = None,
    ) -> dict | str:
        """
        Starts a whole video with several scenes in Looptake: script, cast, storyboard, shots, sound, edit and render.
        It takes ten minutes or more, so it returns at once. Read it later with check_production.
        :param title: A short name for the video.
        :param idea: The idea in one to three sentences.
        :param template: The kind of video.
        :param seconds: The length to aim for.
        """
        try:
            stages = ["script", "cast", "storyboard", "shots", "sound", "edit", "render", "review"]
            body = {
                "title": title,
                "idea": idea,
                "template": template,
                "seconds": seconds,
                "draft": self.valves.draft,
                "gates": {stage: "auto" for stage in stages},
            }
            made = await self._call("POST", "/productions", self._key(__user__), body)
            return {
                "production_id": made["id"],
                "status": made["status"],
                "next": "Use check_production in some minutes.",
            }
        except LooptakeError as error:
            return str(error)

    async def check_production(self, production_id: str, __user__: Optional[dict] = None) -> Any:
        """
        Reads a production that make_production started, and shows its video when it is ready.
        :param production_id: The production_id that make_production returned.
        """
        try:
            key = self._key(__user__)
            path = f"/productions/{production_id}"
            now = await self._call("GET", path, key)
            stages = {stage["stage"]: stage["status"] for stage in now["stages"]}
            if stages.get("render") != "done":
                return {"status": now["status"], "stages": stages}
            video = await self._call("GET", f"{path}/export", key)
            output = [{"kind": "video", "url": video["videoUrl"]}]
            return self._show(output, now["title"], {"status": now["status"], "captions_url": video.get("srtUrl")})
        except LooptakeError as error:
            return str(error)

    async def _generate(self, kind: str, model: str, body: dict, user: Optional[dict], emit: Emitter) -> Any:
        started = time.monotonic()
        try:
            key = self._key(user)
            await self._status(emit, f"Looptake starts the {kind}")
            body = {
                **body,
                "kind": kind,
                "models": [model or await self._default_model(kind, key)],
                "draft": self.valves.draft,
            }
            run = await self._call("POST", "/lab/runs", key, body)
            pause = FIRST_PAUSE
            while run["status"] not in ("succeeded", "failed"):
                spent = int(time.monotonic() - started)
                if spent > self.valves.max_wait_minutes * 60:
                    raise LooptakeError(
                        f"The {kind} is not ready yet. It goes on in Looptake, and will be in the library there."
                    )
                await self._status(emit, f"Looptake makes the {kind}: {spent} s")
                await asyncio.sleep(pause)
                pause = min(pause * 1.4, LONGEST_PAUSE)
                run = await self._call("GET", f"/lab/runs/{run['id']}", key)
            item = run["items"][0]
            if not item["outputs"]:
                raise LooptakeError(f"Looptake could not make the {kind}: {item['error']}. A failed job costs nothing.")
            await self._status(emit, f"The {kind} is ready", done=True)
            return self._show(item["outputs"], body["prompt"], {"model": item["model"]})
        except LooptakeError as error:
            await self._status(emit, f"The {kind} failed", done=True)
            return str(error)

    async def _default_model(self, kind: str, key: str) -> str:
        """The default of the server when the key may read it, else the first model that it runs."""
        try:
            defaults = (await self._call("GET", "/providers", key)).get("defaults") or []
            for default in defaults:
                if default["role"] == kind:
                    return str(default["model"])
        except LooptakeError:
            pass
        models = (await self._call("GET", f"/models?kind={kind}&available=true", key))["models"]
        if not models:
            raise LooptakeError(
                f"Your Looptake has no model for {kind}. Add a provider in Looptake under Settings, Providers."
            )
        return str(models[0]["id"])

    def _key(self, user: Optional[dict]) -> str:
        own = (user or {}).get("valves")
        key = (getattr(own, "api_key", "") or self.valves.api_key).strip()
        if not key:
            raise LooptakeError(
                "Set a Looptake API key in the valves of this tool. Make one in Looptake under Settings, Developers."
            )
        return key

    async def _call(self, method: str, path: str, key: str, body: Optional[dict] = None) -> Any:
        # The key is the same for each attempt, so that a repeat never starts or bills a second job.
        headers = {"Authorization": f"Bearer {key}", "Idempotency-Key": str(uuid.uuid4())}
        url = self.valves.api_url.strip().rstrip("/") + path
        for attempt in range(ATTEMPTS):
            try:
                async with httpx.AsyncClient(timeout=60) as client:
                    response = await client.request(method, url, headers=headers, json=body)
            except httpx.HTTPError as error:
                problem = (
                    f"Looptake did not answer ({type(error).__name__}). Check the API URL in the valves of this tool."
                )
            else:
                try:
                    answer = response.json()
                except json.JSONDecodeError:
                    answer = {}
                if response.is_success and "data" in answer:
                    return answer["data"]
                if response.status_code == 401:
                    raise LooptakeError(
                        "The Looptake API key is not valid. Make one in Looptake under Settings, Developers."
                    )
                said = (answer.get("error") or {}).get("message")
                problem = said or "The API URL did not answer as Looptake does. It must end in /api/v1."
                if response.status_code != 429 and response.status_code < 500:
                    raise LooptakeError(problem)
            await asyncio.sleep(2**attempt)
        raise LooptakeError(problem)

    @staticmethod
    async def _status(emit: Emitter, text: str, done: bool = False) -> None:
        if emit:
            await emit({"type": "status", "data": {"description": text, "done": done}})

    @staticmethod
    def _show(outputs: list[dict], alt: str, about: dict) -> Shown:
        """The files in the chat, and their URLs for the model, so that it can use one in the next step."""
        media = "".join(
            TAGS[output["kind"]].format(url=html.escape(output["url"], quote=True), alt=html.escape(alt, quote=True))
            for output in outputs
        )
        context = {
            "shown_to_the_user": [{"kind": output["kind"], "url": output["url"]} for output in outputs],
            **about,
        }
        return HTMLResponse(PAGE.format(media=media), headers={"Content-Disposition": "inline"}), context
