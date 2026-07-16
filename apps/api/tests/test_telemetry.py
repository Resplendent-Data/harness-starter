import pytest
from harness_app.config import Settings
from harness_app.telemetry import LangSmithTelemetry


def test_langsmith_run_config_groups_turns_without_usernames() -> None:
    config = LangSmithTelemetry.run_config(
        conversation_id="conversation-123",
        user_id="user-456",
    )

    assert config.get("run_name") == "chat_turn"
    assert config.get("tags") == ["harness-starter", "chat"]
    assert config.get("metadata") == {
        "thread_id": "conversation-123",
        "app_user_id": "user-456",
        "application": "harness-starter",
    }


def test_langsmith_requires_an_api_key_when_enabled() -> None:
    telemetry = LangSmithTelemetry(
        Settings(langsmith_tracing=True, langsmith_api_key=None)
    )

    with pytest.raises(ValueError, match="LANGSMITH_API_KEY"):
        telemetry.context()
