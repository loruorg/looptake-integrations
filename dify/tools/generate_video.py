from typing import Any

from dify_plugin import Tool
from dify_plugin.entities import ParameterOption

from looptake_api.client import urls
from looptake_api.jobs import Messages
from looptake_api.models import generate, model_options


class GenerateVideo(Tool):
    def _fetch_parameter_options(self, parameter: str) -> list[ParameterOption]:
        return model_options(self, "video")

    def _invoke(self, tool_parameters: dict[str, Any]) -> Messages:
        seconds = tool_parameters.get("seconds")
        yield from generate(
            self,
            "video",
            tool_parameters,
            prompt=tool_parameters.get("prompt"),
            firstFrame=tool_parameters.get("first_frame"),
            references=urls(tool_parameters.get("references")),
            seconds=int(seconds) if seconds else None,
            aspectRatio=tool_parameters.get("aspect_ratio"),
            # A model that never makes sound refuses `true`.
            audio=False if tool_parameters.get("sound") is False else None,
            tier=tool_parameters.get("resolution"),
            draft=bool(tool_parameters.get("draft")),
        )
