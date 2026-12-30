from typing import Any

from dify_plugin import Tool
from dify_plugin.entities import ParameterOption

from looptake_api.jobs import Messages
from looptake_api.models import generate, model_options


class GenerateSpeech(Tool):
    def _fetch_parameter_options(self, parameter: str) -> list[ParameterOption]:
        return model_options(self, "speech")

    def _invoke(self, tool_parameters: dict[str, Any]) -> Messages:
        yield from generate(
            self,
            "speech",
            tool_parameters,
            prompt=tool_parameters.get("text"),
            voice=tool_parameters.get("voice"),
            instructions=tool_parameters.get("instructions"),
        )
