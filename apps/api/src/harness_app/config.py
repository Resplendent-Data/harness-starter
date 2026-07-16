from __future__ import annotations

from pathlib import Path

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

API_ROOT = Path(__file__).resolve().parents[2]
REPO_ROOT = Path(__file__).resolve().parents[4]


class Settings(BaseSettings):
    """Application settings loaded from environment variables and the repo-level .env file."""

    model_config = SettingsConfigDict(
        env_file=REPO_ROOT / ".env",
        env_file_encoding="utf-8",
        env_ignore_empty=True,
        extra="ignore",
        frozen=True,
        validate_by_alias=True,
        validate_by_name=True,
    )

    database_url: str = f"sqlite:///{API_ROOT / 'data' / 'app.db'}"
    openai_api_key: SecretStr | None = None
    openai_model: str = "gpt-5.6-luna"
    langsmith_tracing: bool = False
    langsmith_api_key: SecretStr | None = None
    langsmith_project: str = "harness-starter"
    langsmith_endpoint: str = "https://api.smith.langchain.com"
    langsmith_workspace_id: str | None = None
    session_cookie_name: str = "harness_session"
    session_days: int = Field(default=7, ge=1, le=365)
    secure_cookies: bool = False
    demo_admin_username: str = "admin"
    demo_admin_password: str = "changeme"
    static_dir: Path = REPO_ROOT / "apps" / "web" / "dist"
    debug: bool = False
