import json
from typing import Any
from urllib.parse import quote

from dify_plugin import Tool

from looptake_api.client import LooptakeError, filled
from looptake_api.jobs import Messages, start


class RunApp(Tool):
    def _invoke(self, tool_parameters: dict[str, Any]) -> Messages:
        try:
            inputs = json.loads(tool_parameters.get("inputs") or "{}")
        except ValueError:
            inputs = None
        if not isinstance(inputs, dict):
            raise LooptakeError('Inputs must be a JSON object, such as {"photo": "https://example.com/me.jpg"}.')
        app = quote(str(tool_parameters.get("app") or "").strip(), safe="")
        seconds = tool_parameters.get("seconds")
        body = filled(
            {
                "seconds": int(seconds) if seconds else None,
                "consent": bool(tool_parameters.get("consent")) or None,
                "draft": bool(tool_parameters.get("draft")),
            }
        )
        yield from start(
            self, "app_run", f"/apps/{app}/runs", {"inputs": inputs, **body}, tool_parameters.get("wait_seconds")
        )
