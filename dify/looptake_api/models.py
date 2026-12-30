"""What the tools that generate share. They are functions, because Dify takes one tool class in a file."""

from typing import Any

from dify_plugin import Tool
from dify_plugin.entities import I18nObject, ParameterOption

from looptake_api.client import Client, filled
from looptake_api.jobs import Messages, start


def model_options(tool: Tool, kind: str) -> list[ParameterOption]:
    """The models that the server of the user can run now."""
    models = Client(tool.runtime.credentials).get(f"/models?kind={kind}&available=true")["models"]
    return [ParameterOption(value=model["id"], label=I18nObject(en_US=model["name"])) for model in models]


def generate(tool: Tool, kind: str, parameters: dict[str, Any], **fields: Any) -> Messages:
    """Runs one model and waits for its files."""
    body = filled({"kind": kind, "models": [parameters.get("model")], **fields})
    yield from start(tool, "generation", "/lab/runs", body, parameters.get("wait_seconds"))
