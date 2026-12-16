from typing import Optional

from fastapi import APIRouter, HTTPException
from sqlmodel import Session, select

from app.core.database import engine
from app.models import Task
from app.schemas import DeleteResponse, TaskCreate, TaskResponse

router = APIRouter()


@router.get("/api/tasks", response_model=list[TaskResponse])
def tasks(date: Optional[str] = None, user_id: Optional[int] = None):
    with Session(engine) as db:
        statement = select(Task)
        if date:
            statement = statement.where(Task.date == date)
        if user_id:
            statement = statement.where(Task.user_id == user_id)
        return db.exec(statement).all()


@router.post("/api/tasks", response_model=TaskResponse)
def create_task(payload: TaskCreate):
    with Session(engine) as db:
        values = payload.model_dump()
        values["end_date"] = values["end_date"] or values["date"]
        item = Task(**values)
        db.add(item)
        db.commit()
        db.refresh(item)
        return item


@router.patch("/api/tasks/{task_id}", response_model=TaskResponse)
def toggle_task(task_id: int):
    with Session(engine) as db:
        item = db.get(Task, task_id)
        if not item:
            raise HTTPException(404, "Task not found")
        item.done = not item.done
        db.add(item)
        db.commit()
        db.refresh(item)
        return item


@router.delete("/api/tasks/{task_id}", response_model=DeleteResponse)
def delete_task(task_id: int):
    with Session(engine) as db:
        item = db.get(Task, task_id)
        if not item:
            raise HTTPException(404, "Task not found")
        db.delete(item)
        db.commit()
        return {"deleted": True}


@router.put("/api/tasks/{task_id}", response_model=TaskResponse)
def update_task(task_id: int, payload: TaskCreate):
    with Session(engine) as db:
        item = db.get(Task, task_id)
        if not item:
            raise HTTPException(404, "Task not found")
        values = payload.model_dump()
        values["end_date"] = values["end_date"] or values["date"]
        for field, value in values.items():
            setattr(item, field, value)
        db.add(item)
        db.commit()
        db.refresh(item)
        return item
