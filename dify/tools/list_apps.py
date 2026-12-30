from typing import Any

from dify_plugin import Tool

from looptake_api.client import Client
from looptake_api.jobs import Messages


class ListApps(Tool):
    def _invoke(self, tool_parameters: dict[str, Any]) -> Messages:
        apps = Client(self.runtime.credentials).get("/apps")
        yield self.create_json_message(
            {"apps": [{key: app[key] for key in ("id", "name", "summary", "output", "inputs")} for app in apps]}
        )
