from datetime import timedelta
from typing import Optional

from fastapi import APIRouter, HTTPException
from sqlmodel import Session, select

from app.core.database import engine
from app.core.utils import iso_utc, parse_dt, utc_now
from app.models import ChatMessage, User
from app.schemas import (
    ChatCreate,
    ChatMessageResponse,
    ChatMessagesResponse,
    ReactionToggle,
    ReportCreate,
)
from app.services.chat import CHAT_REACTIONS

router = APIRouter()


@router.get("/api/chat", response_model=ChatMessagesResponse)
def chat_messages(since: Optional[str] = None, limit: int = 200):
    # Without `since`: the latest messages. With `since`: everything new or changed
    # (new reactions, deletions) since then, with a few seconds of overlap.
    with Session(engine) as db:
        if since:
            try:
                cutoff = iso_utc(parse_dt(since) - timedelta(seconds=5))
            except ValueError:
                raise HTTPException(400, "Bad 'since' time")
            rows = db.exec(
                select(ChatMessage).where(ChatMessage.updated_at > cutoff).order_by(ChatMessage.id)
            ).all()
        else:
            rows = db.exec(
                select(ChatMessage).order_by(ChatMessage.id.desc()).limit(max(1, min(limit, 500)))
            ).all()[::-1]
        return {"messages": rows, "server_time": iso_utc(utc_now())}


@router.post("/api/chat", response_model=ChatMessageResponse)
def send_chat_message(payload: ChatCreate):
    text = payload.text.strip()
    if not text:
        raise HTTPException(400, "Message is empty")
    if len(text) > 2000:
        raise HTTPException(400, "Message is too long (2000 characters max)")
    with Session(engine) as db:
        if not db.get(User, payload.user_id):
            raise HTTPException(404, "User not found")
        now = iso_utc(utc_now())
        item = ChatMessage(user_id=payload.user_id, kind="text", text=text, reactions={}, created_at=now, updated_at=now)
        db.add(item)
        db.commit()
        db.refresh(item)
        return item


@router.post("/api/chat/report", response_model=ChatMessageResponse)
def post_daily_report(payload: ReportCreate):
    # One report per person per day: posting again the same day updates it.
    report = payload.report or {}
    day = str(report.get("date") or "")[:10]
    if len(day) != 10:
        raise HTTPException(400, "Report needs a date (YYYY-MM-DD)")
    with Session(engine) as db:
        if not db.get(User, payload.user_id):
            raise HTTPException(404, "User not found")
        now = iso_utc(utc_now())
        existing = None
        for row in db.exec(select(ChatMessage).where(
            ChatMessage.user_id == payload.user_id,
            ChatMessage.kind == "report",
            ChatMessage.deleted == False,  # noqa: E712
        )).all():
            if (row.report or {}).get("date") == day:
                existing = row
                break
        notes = str(report.get("notes") or "")[:2000]
        if existing:
            existing.report = {**report, "date": day}
            existing.text = notes
            existing.updated_at = now
            item = existing
        else:
            item = ChatMessage(
                user_id=payload.user_id, kind="report", text=notes, report={**report, "date": day},
                reactions={}, created_at=now, updated_at=now,
            )
        db.add(item)
        db.commit()
        db.refresh(item)
        return item


@router.post("/api/chat/{message_id}/react", response_model=ChatMessageResponse)
def react_to_message(message_id: int, payload: ReactionToggle):
    if payload.emoji not in CHAT_REACTIONS:
        raise HTTPException(400, "Unknown reaction")
    with Session(engine) as db:
        item = db.get(ChatMessage, message_id)
        if not item or item.deleted:
            raise HTTPException(404, "Message not found")
        reactions = {emoji: list(ids) for emoji, ids in (item.reactions or {}).items()}
        people = reactions.get(payload.emoji, [])
        if payload.user_id in people:
            people = [person for person in people if person != payload.user_id]
        else:
            people = people + [payload.user_id]
        if people:
            reactions[payload.emoji] = people
        else:
            reactions.pop(payload.emoji, None)
        item.reactions = reactions
        item.updated_at = iso_utc(utc_now())
        db.add(item)
        db.commit()
        db.refresh(item)
        return item


@router.delete("/api/chat/{message_id}", response_model=ChatMessageResponse)
def delete_chat_message(message_id: int, user_id: int):
    with Session(engine) as db:
        item = db.get(ChatMessage, message_id)
        if not item:
            raise HTTPException(404, "Message not found")
        if item.user_id != user_id:
            raise HTTPException(403, "You can only delete your own messages")
        item.deleted = True
        item.text = ""
        item.report = None
        item.reactions = {}
        item.updated_at = iso_utc(utc_now())
        db.add(item)
        db.commit()
        db.refresh(item)
        return item


@router.get("/api/reports", response_model=list[ChatMessageResponse])
def daily_reports(user_id: int, limit: int = 30):
    with Session(engine) as db:
        return db.exec(
            select(ChatMessage)
            .where(ChatMessage.user_id == user_id, ChatMessage.kind == "report", ChatMessage.deleted == False)  # noqa: E712
            .order_by(ChatMessage.id.desc())
            .limit(max(1, min(limit, 100)))
        ).all()
