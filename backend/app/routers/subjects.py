from typing import Optional

from fastapi import APIRouter, HTTPException
from sqlmodel import Session, select

from app.core.database import engine
from app.models import Subject
from app.schemas import DeleteResponse, SubjectCreate, SubjectResponse

router = APIRouter()


@router.get("/api/subjects", response_model=list[SubjectResponse])
def get_subjects(user_id: Optional[int] = None):
    with Session(engine) as db:
        statement = select(Subject)
        if user_id:
            statement = statement.where(Subject.user_id == user_id)
        return db.exec(statement.order_by(Subject.name)).all()


@router.post("/api/subjects", response_model=SubjectResponse)
def create_subject(payload: SubjectCreate):
    with Session(engine) as db:
        name = payload.name.strip()
        if not name:
            raise HTTPException(400, "Subject name cannot be empty")
        existing = db.exec(
            select(Subject).where(Subject.user_id == payload.user_id, Subject.name == name)
        ).first()
        if existing:
            existing.description = payload.description.strip()
            db.add(existing)
            db.commit()
            db.refresh(existing)
            return existing
        item = Subject(
            user_id=payload.user_id,
            name=name,
            description=payload.description.strip(),
        )
        db.add(item)
        db.commit()
        db.refresh(item)
        return item


@router.delete("/api/subjects/{subject_id}", response_model=DeleteResponse)
def delete_subject(subject_id: int):
    with Session(engine) as db:
        item = db.get(Subject, subject_id)
        if not item:
            raise HTTPException(404, "Subject not found")
        db.delete(item)
        db.commit()
        return {"deleted": True}


@router.put("/api/subjects/{subject_id}", response_model=SubjectResponse)
def update_subject(subject_id: int, payload: SubjectCreate):
    with Session(engine) as db:
        item = db.get(Subject, subject_id)
        if not item:
            raise HTTPException(404, "Subject not found")
        item.name = payload.name.strip()
        item.description = payload.description.strip()
        db.add(item)
        db.commit()
        db.refresh(item)
        return item
