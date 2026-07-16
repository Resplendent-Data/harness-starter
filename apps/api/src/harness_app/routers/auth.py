from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, HTTPException, Request, Response, status
from sqlalchemy import delete, select

from harness_app.auth import (
    hash_session_token,
    new_session_token,
    verify_password,
)
from harness_app.dependencies import CurrentUser, DbSession
from harness_app.models import AuthSession, User
from harness_app.schemas import LoginRequest, UserPublic

router = APIRouter(prefix="/api/auth", tags=["authentication"])


@router.post("/login", response_model=UserPublic)
def login(payload: LoginRequest, request: Request, response: Response, db: DbSession) -> User:
    username = payload.username.strip().lower()
    user = db.scalar(select(User).where(User.username == username))
    if (
        user is None
        or not user.is_active
        or not verify_password(payload.password, user.password_hash)
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password"
        )

    settings = request.app.state.settings
    raw_token = new_session_token()
    expires_at = datetime.now(UTC) + timedelta(days=settings.session_days)
    db.add(
        AuthSession(
            token_hash=hash_session_token(raw_token),
            user_id=user.id,
            expires_at=expires_at,
        )
    )
    db.commit()
    response.set_cookie(
        key=settings.session_cookie_name,
        value=raw_token,
        max_age=settings.session_days * 24 * 60 * 60,
        httponly=True,
        secure=settings.secure_cookies,
        samesite="lax",
        path="/",
    )
    return user


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(request: Request, response: Response, db: DbSession) -> None:
    settings = request.app.state.settings
    raw_token = request.cookies.get(settings.session_cookie_name)
    if raw_token:
        db.execute(
            delete(AuthSession).where(AuthSession.token_hash == hash_session_token(raw_token))
        )
        db.commit()
    response.delete_cookie(settings.session_cookie_name, path="/")


@router.get("/me", response_model=UserPublic)
def me(user: CurrentUser) -> User:
    return user
