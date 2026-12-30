from typing import Any

from dify_plugin import Tool

from looptake_api.jobs import Messages, read


class GetResult(Tool):
    def _invoke(self, tool_parameters: dict[str, Any]) -> Messages:
        kind = str(tool_parameters.get("type") or "")
        yield from read(self, kind, tool_parameters.get("id"), tool_parameters.get("wait_seconds"))
