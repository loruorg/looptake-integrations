from typing import Any

from dify_plugin import Tool

from looptake_api.client import filled
from looptake_api.jobs import Messages, start

TITLE_LENGTH = 80
# The stages where the templates stop for a person.
NO_STOPS = {"script": "auto", "storyboard": "auto"}


class MakeProduction(Tool):
    def _invoke(self, tool_parameters: dict[str, Any]) -> Messages:
        idea = str(tool_parameters.get("idea") or "").strip()
        seconds = tool_parameters.get("seconds")
        body = filled(
            {
                "template": tool_parameters.get("template"),
                "idea": idea,
                "title": tool_parameters.get("title") or idea[:TITLE_LENGTH],
                "aspect": tool_parameters.get("aspect_ratio"),
                "seconds": int(seconds) if seconds else None,
                "language": tool_parameters.get("language"),
                "draft": bool(tool_parameters.get("draft")),
                "gates": None if tool_parameters.get("approve") else NO_STOPS,
            }
        )
        yield from start(self, "production", "/productions", body, tool_parameters.get("wait_seconds"))
