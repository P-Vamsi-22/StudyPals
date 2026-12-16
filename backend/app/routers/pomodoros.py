from typing import Optional

from fastapi import APIRouter, HTTPException
from sqlmodel import Session, select

from app.core.database import engine
from app.models import PomodoroPreset
from app.schemas import DeleteResponse, PomodoroPresetCreate, PomodoroPresetResponse

router = APIRouter()


@router.get("/api/pomodoros", response_model=list[PomodoroPresetResponse])
def pomodoros(user_id: Optional[int] = None):
    with Session(engine) as db:
        statement = select(PomodoroPreset)
        if user_id:
            statement = statement.where(PomodoroPreset.user_id == user_id)
        return db.exec(statement.order_by(PomodoroPreset.id)).all()


@router.post("/api/pomodoros", response_model=PomodoroPresetResponse)
def create_pomodoro(payload: PomodoroPresetCreate):
    with Session(engine) as db:
        item = PomodoroPreset(**payload.model_dump())
        db.add(item)
        db.commit()
        db.refresh(item)
        return item


@router.delete("/api/pomodoros/{preset_id}", response_model=DeleteResponse)
def delete_pomodoro(preset_id: int):
    with Session(engine) as db:
        item = db.get(PomodoroPreset, preset_id)
        if not item:
            raise HTTPException(404, "Pomodoro preset not found")
        db.delete(item)
        db.commit()
        return {"deleted": True}


@router.patch("/api/pomodoros/{preset_id}", response_model=PomodoroPresetResponse)
def update_pomodoro(preset_id: int, payload: PomodoroPresetCreate):
    with Session(engine) as db:
        item = db.get(PomodoroPreset, preset_id)
        if not item:
            raise HTTPException(404, "Pomodoro preset not found")
        for field, value in payload.model_dump().items():
            setattr(item, field, value)
        db.add(item)
        db.commit()
        db.refresh(item)
        return item
