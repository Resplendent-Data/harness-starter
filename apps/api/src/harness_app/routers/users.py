from __future__ import annotations

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from harness_app.auth import hash_password
from harness_app.dependencies import AdminUser, DbSession
from harness_app.models import AuthSession, User
from harness_app.schemas import PasswordReset, UserCreate, UserPublic

router = APIRouter(prefix="/api/users", tags=["users"])


@router.get("", response_model=list[UserPublic])
def list_users(_: AdminUser, db: DbSession) -> list[User]:
    return list(db.scalars(select(User).order_by(User.username)))


@router.post("", response_model=UserPublic, status_code=status.HTTP_201_CREATED)
def create_user(
    payload: UserCreate,
    _: AdminUser,
    db: DbSession,
) -> User:
    user = User(
        username=payload.username,
        password_hash=hash_password(payload.password),
        is_admin=payload.is_admin,
        is_active=True,
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail="That username already exists") from exc
    db.refresh(user)
    return user


@router.put("/{user_id}/password", response_model=UserPublic)
def reset_password(
    user_id: str,
    payload: PasswordReset,
    _: AdminUser,
    db: DbSession,
) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found")
    user.password_hash = hash_password(payload.password)
    for auth_session in db.scalars(select(AuthSession).where(AuthSession.user_id == user.id)):
        db.delete(auth_session)
    db.commit()
    db.refresh(user)
    return user
