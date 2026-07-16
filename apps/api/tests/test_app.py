from __future__ import annotations

import json
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from harness_app.config import REPO_ROOT, Settings
from harness_app.main import create_app


@pytest.fixture
def app_client(tmp_path: Path) -> Iterator[tuple[TestClient, object]]:
    settings = Settings(
        database_url=f"sqlite:///{tmp_path / 'test.db'}",
        openai_api_key=None,
        demo_admin_username="admin",
        demo_admin_password="changeme",
        static_dir=tmp_path / "missing-static",
    )
    app = create_app(settings)
    with TestClient(app) as client:
        yield client, app


def login(client: TestClient, username: str, password: str) -> None:
    response = client.post("/api/auth/login", json={"username": username, "password": password})
    assert response.status_code == 200, response.text


def logout(client: TestClient) -> None:
    response = client.post("/api/auth/logout")
    assert response.status_code == 204


def test_seeded_admin_can_log_in_and_manage_users(app_client: tuple[TestClient, object]) -> None:
    client, _ = app_client
    login(client, "admin", "changeme")

    me = client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["username"] == "admin"
    assert me.json()["is_admin"] is True

    created = client.post(
        "/api/users",
        json={"username": "analyst", "password": "first-password", "is_admin": False},
    )
    assert created.status_code == 201

    users = client.get("/api/users")
    assert users.status_code == 200
    assert [user["username"] for user in users.json()] == ["admin", "analyst"]

    reset = client.put(
        f"/api/users/{created.json()['id']}/password", json={"password": "second-password"}
    )
    assert reset.status_code == 200

    logout(client)
    login(client, "analyst", "second-password")
    assert client.get("/api/users").status_code == 403


def test_users_can_only_access_their_own_conversations(
    app_client: tuple[TestClient, object],
) -> None:
    client, _ = app_client
    login(client, "admin", "changeme")
    for username in ("alice", "bob"):
        response = client.post(
            "/api/users",
            json={"username": username, "password": "test-password", "is_admin": False},
        )
        assert response.status_code == 201
    logout(client)

    login(client, "alice", "test-password")
    conversation = client.post("/api/conversations", json={"title": "Alice only"})
    assert conversation.status_code == 201
    conversation_id = conversation.json()["id"]
    logout(client)

    login(client, "bob", "test-password")
    assert client.get(f"/api/conversations/{conversation_id}/messages").status_code == 404
    assert client.delete(f"/api/conversations/{conversation_id}").status_code == 404
    assert client.get("/api/conversations").json() == []


def test_chat_streams_tokens_and_persists_the_completed_reply(
    app_client: tuple[TestClient, object],
) -> None:
    client, app = app_client
    login(client, "admin", "changeme")
    conversation = client.post("/api/conversations", json={"title": "New conversation"})
    conversation_id = conversation.json()["id"]
    expected_conversation_id = conversation_id

    async def fake_stream(  # type: ignore[no-untyped-def]
        messages: list[dict[str, str]], *, conversation_id: str, user_id: str
    ):
        assert messages[-1] == {"role": "user", "content": "Say hello"}
        assert conversation_id == expected_conversation_id
        assert user_id
        yield "Hello"
        yield " there."

    app.state.harness.stream = fake_stream  # type: ignore[attr-defined]
    response = client.post(
        f"/api/conversations/{conversation_id}/messages",
        json={"content": "Say hello"},
    )
    assert response.status_code == 200
    events = [json.loads(line) for line in response.text.splitlines()]
    assert [event["type"] for event in events] == ["start", "token", "token", "done"]
    assert events[-1]["message"]["content"] == "Hello there."

    messages = client.get(f"/api/conversations/{conversation_id}/messages")
    assert [(item["role"], item["content"]) for item in messages.json()] == [
        ("user", "Say hello"),
        ("assistant", "Hello there."),
    ]
    conversations = client.get("/api/conversations")
    assert conversations.json()[0]["title"] == "Say hello"


def test_stream_reports_missing_model_configuration_without_crashing(
    app_client: tuple[TestClient, object],
) -> None:
    client, _ = app_client
    login(client, "admin", "changeme")
    conversation_id = client.post("/api/conversations", json={"title": "New conversation"}).json()[
        "id"
    ]

    response = client.post(
        f"/api/conversations/{conversation_id}/messages", json={"content": "Hello"}
    )
    events = [json.loads(line) for line in response.text.splitlines()]
    assert events[-1] == {
        "type": "error",
        "message": "OpenAI is not configured. Add OPENAI_API_KEY to your .env file.",
    }


def test_settings_load_and_validate_environment_values(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENAI_API_KEY", "test-secret")
    monkeypatch.setenv("OPENAI_MODEL", "openai:test-model")
    monkeypatch.setenv("LANGSMITH_TRACING", "true")
    monkeypatch.setenv("LANGSMITH_API_KEY", "test-langsmith-secret")
    monkeypatch.setenv("LANGSMITH_PROJECT", "test-project")
    monkeypatch.setenv("SESSION_DAYS", "14")
    monkeypatch.setenv("SECURE_COOKIES", "true")

    settings = Settings()

    assert settings.model_config.get("env_file") == REPO_ROOT / ".env"
    assert settings.openai_api_key is not None
    assert settings.openai_api_key.get_secret_value() == "test-secret"
    assert settings.openai_model == "openai:test-model"
    assert settings.langsmith_tracing is True
    assert settings.langsmith_api_key is not None
    assert settings.langsmith_api_key.get_secret_value() == "test-langsmith-secret"
    assert settings.langsmith_project == "test-project"
    assert settings.session_days == 14
    assert settings.secure_cookies is True


def test_env_example_documents_every_application_setting() -> None:
    documented_keys: set[str] = set()
    for line in (REPO_ROOT / ".env.example").read_text().splitlines():
        assignment = line.removeprefix("# ").strip()
        if "=" not in assignment:
            continue
        key, _ = assignment.split("=", maxsplit=1)
        if key.isupper():
            documented_keys.add(key)

    expected_keys = {field_name.upper() for field_name in Settings.model_fields}

    assert documented_keys == expected_keys
