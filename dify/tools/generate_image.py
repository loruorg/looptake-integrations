from typing import Any

from dify_plugin import Tool
from dify_plugin.entities import ParameterOption

from looptake_api.client import urls
from looptake_api.jobs import Messages
from looptake_api.models import generate, model_options


class GenerateImage(Tool):
    def _fetch_parameter_options(self, parameter: str) -> list[ParameterOption]:
        return model_options(self, "image")

    def _invoke(self, tool_parameters: dict[str, Any]) -> Messages:
        count = tool_parameters.get("count")
        yield from generate(
            self,
            "image",
            tool_parameters,
            prompt=tool_parameters.get("prompt"),
            references=urls(tool_parameters.get("references")),
            aspectRatio=tool_parameters.get("aspect_ratio"),
            count=int(count) if count else None,
            tier=tool_parameters.get("resolution"),
            draft=bool(tool_parameters.get("draft")),
        )
