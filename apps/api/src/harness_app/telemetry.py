from __future__ import annotations

from contextlib import AbstractContextManager

from langchain_core.runnables import RunnableConfig
from langsmith import Client, tracing_context

from harness_app.config import Settings


class LangSmithTelemetry:
    """Optional LangSmith tracing configured without mutating process environment variables."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self._client: Client | None = None

    def context(self) -> AbstractContextManager[None]:
        if not self.settings.langsmith_tracing:
            return tracing_context(enabled=False)

        api_key = self.settings.langsmith_api_key
        if api_key is None:
            raise ValueError(
                "LangSmith tracing is enabled but LANGSMITH_API_KEY is not configured."
            )
        if self._client is None:
            self._client = Client(
                api_key=api_key.get_secret_value(),
                api_url=self.settings.langsmith_endpoint,
                workspace_id=self.settings.langsmith_workspace_id,
            )
        return tracing_context(
            enabled=True,
            client=self._client,
            project_name=self.settings.langsmith_project,
        )

    @staticmethod
    def run_config(*, conversation_id: str, user_id: str) -> RunnableConfig:
        return {
            "run_name": "chat_turn",
            "tags": ["harness-starter", "chat"],
            "metadata": {
                "thread_id": conversation_id,
                "app_user_id": user_id,
                "application": "harness-starter",
            },
        }

    def close(self) -> None:
        if self._client is not None:
            self._client.close(timeout=5.0)
