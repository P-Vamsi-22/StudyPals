from fastapi import APIRouter, HTTPException
from sqlmodel import Session, select

from app.core.config import settings
from app.core.database import engine
from app.models import (
    User, StudySession, Task, Subject,
    PomodoroPreset, SyllabusProgress, Friendship,
)
from app.schemas import AiChatRequest, AiChatResponse
from app.services.ai_agent import generate_study_reply

router = APIRouter()


@router.post("/api/ai/chat", response_model=AiChatResponse)
def ai_chat(payload: AiChatRequest):
    message = payload.message.strip()
    if not message:
        raise HTTPException(400, "Message cannot be empty")
    if len(message) > 2000:
        raise HTTPException(400, "Message is too long (2000 characters max)")
    if not payload.user_id:
        raise HTTPException(400, "user_id is required")

    with Session(engine) as db:
        user = db.get(User, payload.user_id)
        if not user:
            raise HTTPException(404, "User not found")

        return generate_study_reply(
            db=db,
            user_id=user.id,
            message=message,
            history=payload.history,
            models={
                "User": User,
                "StudySession": StudySession,
                "Task": Task,
                "Subject": Subject,
                "PomodoroPreset": PomodoroPreset,
                "SyllabusProgress": SyllabusProgress,
                "Friendship": Friendship,
            },
            api_key=settings.GEMINI_API_KEY,
        )
