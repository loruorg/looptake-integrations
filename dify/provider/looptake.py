from typing import Any

from dify_plugin import ToolProvider
from dify_plugin.errors.tool import ToolProviderCredentialValidationError

from looptake_api.client import Client, LooptakeError


class LooptakeProvider(ToolProvider):
    def _validate_credentials(self, credentials: dict[str, Any]) -> None:
        try:
            Client(credentials).get("/me")
        except LooptakeError as error:
            raise ToolProviderCredentialValidationError(str(error)) from None
