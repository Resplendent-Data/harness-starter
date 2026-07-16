from __future__ import annotations

import json
from collections.abc import AsyncIterator

from fastapi import APIRouter, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from harness_app.dependencies import CurrentUser, DbSession
from harness_app.harness import HarnessConfigurationError
from harness_app.models import Conversation, Message, User, utc_now
from harness_app.schemas import (
    ConversationCreate,
    ConversationPublic,
    MessageCreate,
    MessagePublic,
)

router = APIRouter(prefix="/api/conversations", tags=["conversations"])


def _owned_conversation(db: Session, user: User, conversation_id: str) -> Conversation:
    conversation = db.scalar(
        select(Conversation).where(
            Conversation.id == conversation_id,
            Conversation.user_id == user.id,
        )
    )
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return conversation


def _event(event_type: str, **data: object) -> bytes:
    return (json.dumps({"type": event_type, **data}, separators=(",", ":")) + "\n").encode()


@router.get("", response_model=list[ConversationPublic])
def list_conversations(user: CurrentUser, db: DbSession) -> list[Conversation]:
    return list(
        db.scalars(
            select(Conversation)
            .where(Conversation.user_id == user.id)
            .order_by(Conversation.updated_at.desc())
        )
    )


@router.post("", response_model=ConversationPublic, status_code=status.HTTP_201_CREATED)
def create_conversation(
    payload: ConversationCreate,
    user: CurrentUser,
    db: DbSession,
) -> Conversation:
    conversation = Conversation(user_id=user.id, title=payload.title.strip())
    db.add(conversation)
    db.commit()
    db.refresh(conversation)
    return conversation


@router.get("/{conversation_id}/messages", response_model=list[MessagePublic])
def list_messages(
    conversation_id: str,
    user: CurrentUser,
    db: DbSession,
) -> list[Message]:
    _owned_conversation(db, user, conversation_id)
    return list(
        db.scalars(
            select(Message)
            .where(Message.conversation_id == conversation_id)
            .order_by(Message.position)
        )
    )


@router.delete("/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_conversation(
    conversation_id: str,
    user: CurrentUser,
    db: DbSession,
) -> None:
    conversation = _owned_conversation(db, user, conversation_id)
    db.delete(conversation)
    db.commit()


@router.post("/{conversation_id}/messages")
def stream_message(
    conversation_id: str,
    payload: MessageCreate,
    request: Request,
    user: CurrentUser,
    db: DbSession,
) -> StreamingResponse:
    conversation = _owned_conversation(db, user, conversation_id)
    last_position = db.scalar(
        select(func.max(Message.position)).where(Message.conversation_id == conversation.id)
    )
    next_position = (last_position if last_position is not None else -1) + 1
    user_message = Message(
        conversation_id=conversation.id,
        role="user",
        content=payload.content,
        position=next_position,
    )
    db.add(user_message)
    if next_position == 0 and conversation.title == "New conversation":
        conversation.title = payload.content[:80]
    conversation.updated_at = utc_now()
    db.commit()
    db.refresh(user_message)

    history = [
        {"role": message.role, "content": message.content}
        for message in db.scalars(
            select(Message)
            .where(Message.conversation_id == conversation.id)
            .order_by(Message.position)
        )
    ]
    database = request.app.state.database
    harness = request.app.state.harness
    debug = request.app.state.settings.debug

    async def generate() -> AsyncIterator[bytes]:
        yield _event(
            "start",
            user_message=MessagePublic.model_validate(user_message).model_dump(mode="json"),
        )
        chunks: list[str] = []
        try:
            async for chunk in harness.stream(
                history,
                conversation_id=conversation.id,
                user_id=user.id,
            ):
                chunks.append(chunk)
                yield _event("token", content=chunk)
        except HarnessConfigurationError as exc:
            yield _event("error", message=str(exc))
            return
        except Exception as exc:  # the stream has already started, so errors travel as events
            message = (
                f"The AI request failed: {exc}" if debug else "The AI request failed. Try again."
            )
            yield _event("error", message=message)
            return

        content = "".join(chunks).strip()
        if not content:
            yield _event("error", message="The model returned an empty response.")
            return

        with database.session() as write_db:
            current_conversation = write_db.get(Conversation, conversation.id)
            if current_conversation is None:
                yield _event("error", message="The conversation no longer exists.")
                return
            assistant = Message(
                conversation_id=current_conversation.id,
                role="assistant",
                content=content,
                position=next_position + 1,
            )
            current_conversation.updated_at = utc_now()
            write_db.add(assistant)
            write_db.commit()
            write_db.refresh(assistant)
            serialized = MessagePublic.model_validate(assistant).model_dump(mode="json")
        yield _event("done", message=serialized)

    return StreamingResponse(
        generate(),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )
