from fastapi import APIRouter
from sqlmodel import Session

from app.core.database import engine
from app.models import SyllabusProgress
from app.schemas import SyllabusProgressResponse, SyllabusProgressUpdate

router = APIRouter()


@router.get("/api/syllabus/{user_id}", response_model=SyllabusProgressResponse)
def get_syllabus_progress(user_id: int):
    with Session(engine) as db:
        progress = db.get(SyllabusProgress, user_id)
        return {"checked_ids": progress.checked_ids if progress else []}


@router.put("/api/syllabus/{user_id}", response_model=SyllabusProgressResponse)
def update_syllabus_progress(user_id: int, payload: SyllabusProgressUpdate):
    with Session(engine) as db:
        progress = db.get(SyllabusProgress, user_id)
        if not progress:
            progress = SyllabusProgress(user_id=user_id, checked_ids=payload.checked_ids)
        else:
            progress.checked_ids = payload.checked_ids
        db.add(progress)
        db.commit()
        db.refresh(progress)
        return {"checked_ids": progress.checked_ids}
