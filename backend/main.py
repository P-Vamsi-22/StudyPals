from datetime import datetime, timedelta
from typing import Optional
import os
import httpx
from dotenv import load_dotenv
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlmodel import SQLModel, Field, Session, create_engine, select
from sqlalchemy import JSON, Column


load_dotenv(dotenv_path=Path(__file__).with_name(".env"))


DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./study_tracker.db")
engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False})


def calculate_session_xp(seconds: int) -> int:
    if seconds < 60:
        return 0
    return max(1, round(seconds / 300))


class User(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    name: str
    email: str
    avatar: str
    xp: int = 0
    streak: int = 0


class StudySession(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id")
    subject: str
    topic: str
    mode: str
    minutes: int
    seconds: int = 0
    started_at: str
    ended_at: Optional[str] = None
    xp_awarded: bool = False


class Task(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id")
    title: str
    subject: str
    date: str
    end_date: str
    start_time: str = ""
    end_time: str = ""
    done: bool = False


class SessionCreate(BaseModel):
    user_id: int
    subject: str
    topic: str
    mode: str = "Pomodoro"
    minutes: int
    started_at: str
    ended_at: Optional[str] = None


class TaskCreate(BaseModel):
    user_id: int
    title: str
    subject: str
    date: str
    end_date: Optional[str] = None
    start_time: str = ""
    end_time: str = ""


class GoogleLogin(BaseModel):
    credential: str


class Subject(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id")
    name: str
    description: str = ""


class SubjectCreate(BaseModel):
    user_id: int
    name: str
    description: str = ""


class PomodoroPreset(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id")
    name: str
    subject: str
    topic: str
    focus_minutes: int
    break_minutes: int
    sub_tasks: list[str] = Field(default=[], sa_column=Column(JSON, nullable=False))


class PomodoroPresetCreate(BaseModel):
    user_id: int
    name: str
    subject: str = "General"
    topic: str = ""
    focus_minutes: int
    break_minutes: int
    sub_tasks: list[str] = []


class SyllabusProgress(SQLModel, table=True):
    user_id: int = Field(primary_key=True, foreign_key="user.id")
    checked_ids: list[str] = Field(default=[], sa_column=Column(JSON, nullable=False))


class SyllabusProgressUpdate(BaseModel):
    checked_ids: list[str]


class PomodoroState(SQLModel, table=True):
    user_id: int = Field(primary_key=True, foreign_key="user.id")
    running: bool = False
    paused: bool = False
    mode: str = "Focus"
    duration_seconds: int = 25 * 60
    remaining_seconds: int = 25 * 60
    started_at: Optional[str] = None
    preset_id: Optional[int] = None
    updated_at: str = ""


class PomodoroStateUpdate(BaseModel):
    running: bool
    paused: bool = False
    mode: str = "Focus"
    duration_seconds: int
    remaining_seconds: int
    started_at: Optional[str] = None
    preset_id: Optional[int] = None


app = FastAPI(title="Fivefold Study Tracker")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def startup():
    SQLModel.metadata.create_all(engine)
    with engine.begin() as connection:
        session_columns = connection.exec_driver_sql("PRAGMA table_info(studysession)").all()
        session_column_names = {column[1] for column in session_columns}
        if "xp_awarded" not in session_column_names:
            connection.exec_driver_sql(
                "ALTER TABLE studysession ADD COLUMN xp_awarded BOOLEAN NOT NULL DEFAULT 0"
            )
        columns = connection.exec_driver_sql("PRAGMA table_info(studysession)").all()
        if "seconds" not in {column[1] for column in columns}:
            connection.exec_driver_sql(
                "ALTER TABLE studysession ADD COLUMN seconds INTEGER NOT NULL DEFAULT 0"
            )
        task_columns = connection.exec_driver_sql("PRAGMA table_info(task)").all()
        task_column_names = {column[1] for column in task_columns}
        if "end_date" not in task_column_names:
            connection.exec_driver_sql(
                "ALTER TABLE task ADD COLUMN end_date TEXT NOT NULL DEFAULT ''"
            )
            connection.exec_driver_sql(
                "UPDATE task SET end_date = date WHERE end_date = ''"
            )
        if "start_time" not in task_column_names:
            connection.exec_driver_sql(
                "ALTER TABLE task ADD COLUMN start_time TEXT NOT NULL DEFAULT ''"
            )
        if "end_time" not in task_column_names:
            connection.exec_driver_sql(
                "ALTER TABLE task ADD COLUMN end_time TEXT NOT NULL DEFAULT ''"
            )
        preset_columns = connection.exec_driver_sql("PRAGMA table_info(pomodoropreset)").all()
        preset_column_names = {column[1] for column in preset_columns}
        if "sub_tasks" not in preset_column_names:
            connection.exec_driver_sql(
                "ALTER TABLE pomodoropreset ADD COLUMN sub_tasks JSON NOT NULL DEFAULT '[]'"
            )
    with Session(engine) as db:
        users = db.exec(select(User)).all()
        for user in users:
            sessions = db.exec(
                select(StudySession).where(StudySession.user_id == user.id)
            ).all()
            recalculated_xp = 0
            seen = set()
            for study_session in sessions:
                if study_session.ended_at:
                    seconds = study_session.seconds
                    if not seconds:
                        seconds = (study_session.minutes or 0) * 60
                    if study_session.mode == "Pomodoro":
                        key = (
                            study_session.mode,
                            study_session.subject,
                            study_session.topic,
                            study_session.started_at,
                            study_session.ended_at,
                        )
                        if key in seen:
                            continue
                        seen.add(key)
                    recalculated_xp += calculate_session_xp(seconds)
                    study_session.xp_awarded = True
                    db.add(study_session)
            user.xp = recalculated_xp
            db.add(user)

            existing_subs = {s.name.lower() for s in db.exec(select(Subject).where(Subject.user_id == user.id)).all()}
            found_names = set()
            for p in db.exec(select(PomodoroPreset).where(PomodoroPreset.user_id == user.id)).all():
                if p.subject and p.subject.strip():
                    found_names.add(p.subject.strip())
            for s in db.exec(select(StudySession).where(StudySession.user_id == user.id)).all():
                if s.subject and s.subject.strip():
                    found_names.add(s.subject.strip())
            for name in found_names:
                if name.lower() not in existing_subs:
                    db.add(Subject(user_id=user.id, name=name, description=""))
                    existing_subs.add(name.lower())

        db.commit()


@app.get("/api/syllabus/{user_id}")
def get_syllabus_progress(user_id: int):
    with Session(engine) as db:
        progress = db.get(SyllabusProgress, user_id)
        return {"checked_ids": progress.checked_ids if progress else []}


@app.put("/api/syllabus/{user_id}")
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


@app.get("/api/config/google")
def google_config():
    google_client_id = os.getenv("GOOGLE_CLIENT_ID")
    if not google_client_id:
        raise HTTPException(503, "Google OAuth is not configured")
    return {"client_id": google_client_id}


@app.get("/api/pomodoro-state/{user_id}")
def get_pomodoro_state(user_id: int):
    with Session(engine) as db:
        state = db.get(PomodoroState, user_id)
        if not state:
            return {
                "running": False,
                "paused": False,
                "mode": "Focus",
                "duration_seconds": 25 * 60,
                "remaining_seconds": 25 * 60,
                "started_at": None,
                "preset_id": None,
            }
        if state.running and state.started_at:
            elapsed = max(0, int((datetime.now() - datetime.fromisoformat(state.started_at)).total_seconds()))
            state.remaining_seconds = max(0, state.duration_seconds - elapsed)
        return state


@app.put("/api/pomodoro-state/{user_id}")
def update_pomodoro_state(user_id: int, payload: PomodoroStateUpdate):
    with Session(engine) as db:
        state = db.get(PomodoroState, user_id)
        values = payload.model_dump()
        values["updated_at"] = datetime.now().isoformat()
        if not state:
            state = PomodoroState(user_id=user_id, **values)
        else:
            for field, value in values.items():
                setattr(state, field, value)
        db.add(state)
        db.commit()
        db.refresh(state)
        return state


@app.post("/api/auth/google")
async def google_login(payload: GoogleLogin):
    google_client_id = os.getenv("GOOGLE_CLIENT_ID")
    if not google_client_id:
        raise HTTPException(503, "Google OAuth is not configured")

    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.get(
            "https://oauth2.googleapis.com/tokeninfo",
            params={"id_token": payload.credential},
        )
    if response.status_code != 200:
        raise HTTPException(401, "Invalid Google credential")

    profile = response.json()
    if profile.get("aud") != google_client_id:
        raise HTTPException(401, "Google credential was issued for another application")
    if profile.get("email_verified") not in (True, "true"):
        raise HTTPException(401, "Google email is not verified")

    email = profile["email"]
    name = profile.get("name") or email.split("@")[0]
    avatar = profile.get("picture") or name[:1]

    with Session(engine) as db:
        user = db.exec(select(User).where(User.email == email)).first()
        if not user:
            user = User(name=name, email=email, avatar=avatar)
            db.add(user)
            db.commit()
            db.refresh(user)
        else:
            user.name = name
            user.avatar = avatar
            db.add(user)
            db.commit()
            db.refresh(user)
        return user


@app.get("/api/users")
def users():
    with Session(engine) as db:
        return db.exec(select(User).order_by(User.xp.desc())).all()


@app.get("/api/sessions")
def sessions(user_id: Optional[int] = None):
    with Session(engine) as db:
        statement = select(StudySession)
        if user_id:
            statement = statement.where(StudySession.user_id == user_id)
        statement = statement.order_by(StudySession.started_at.desc())
        return db.exec(statement).all()


@app.post("/api/sessions")
def create_session(payload: SessionCreate):
    with Session(engine) as db:
        item = StudySession(**payload.model_dump())
        db.add(item)
        user = db.get(User, payload.user_id)
        if user and not item.xp_awarded:
            earned_xp = calculate_session_xp(payload.minutes * 60)
            user.xp += earned_xp
            item.xp_awarded = earned_xp > 0
            db.add(user)
        db.commit()
        db.refresh(item)
        return item


@app.post("/api/sessions/clock-in")
def clock_in(payload: dict):
    with Session(engine) as db:
        active = db.exec(select(StudySession).where(
            StudySession.user_id == payload["user_id"],
            StudySession.ended_at == None,
        )).first()
        if active:
            raise HTTPException(409, "A study session is already active")
        item = StudySession(
            user_id=payload["user_id"],
            subject=payload.get("subject", "General"),
            topic=payload.get("topic", "Self study"),
            mode="Clock in",
            minutes=0,
            started_at=datetime.now().isoformat(),
        )
        db.add(item)
        db.commit()
        db.refresh(item)
        return item


@app.post("/api/sessions/{session_id}/clock-out")
def clock_out(session_id: int):
    with Session(engine) as db:
        item = db.get(StudySession, session_id)
        if not item:
            raise HTTPException(404, "Session not found")
        if item.ended_at:
            return item
        ended = datetime.now()
        started = datetime.fromisoformat(item.started_at)
        item.ended_at = ended.isoformat()
        item.seconds = max(1, int((ended - started).total_seconds()))
        item.minutes = item.seconds // 60
        user = db.get(User, item.user_id)
        if user and not item.xp_awarded:
            earned_xp = calculate_session_xp(item.seconds)
            user.xp += earned_xp
            item.xp_awarded = earned_xp > 0
            db.add(user)
        db.add(item)
        db.commit()
        db.refresh(item)
        return item


@app.get("/api/pomodoros")
def pomodoros(user_id: Optional[int] = None):
    with Session(engine) as db:
        statement = select(PomodoroPreset)
        if user_id:
            statement = statement.where(PomodoroPreset.user_id == user_id)
        return db.exec(statement.order_by(PomodoroPreset.id)).all()


@app.post("/api/pomodoros")
def create_pomodoro(payload: PomodoroPresetCreate):
    with Session(engine) as db:
        item = PomodoroPreset(**payload.model_dump())
        db.add(item)
        db.commit()
        db.refresh(item)
        return item


@app.delete("/api/pomodoros/{preset_id}")
def delete_pomodoro(preset_id: int):
    with Session(engine) as db:
        item = db.get(PomodoroPreset, preset_id)
        if not item:
            raise HTTPException(404, "Pomodoro preset not found")
        db.delete(item)
        db.commit()
        return {"deleted": True}


@app.patch("/api/pomodoros/{preset_id}")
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


@app.get("/api/subjects")
def get_subjects(user_id: Optional[int] = None):
    with Session(engine) as db:
        statement = select(Subject)
        if user_id:
            statement = statement.where(Subject.user_id == user_id)
        return db.exec(statement.order_by(Subject.name)).all()


@app.post("/api/subjects")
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


@app.delete("/api/subjects/{subject_id}")
def delete_subject(subject_id: int):
    with Session(engine) as db:
        item = db.get(Subject, subject_id)
        if not item:
            raise HTTPException(404, "Subject not found")
        db.delete(item)
        db.commit()
        return {"deleted": True}


@app.put("/api/subjects/{subject_id}")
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


@app.get("/api/tasks")
def tasks(date: Optional[str] = None, user_id: Optional[int] = None):
    with Session(engine) as db:
        statement = select(Task)
        if date:
            statement = statement.where(Task.date == date)
        if user_id:
            statement = statement.where(Task.user_id == user_id)
        return db.exec(statement).all()


@app.post("/api/tasks")
def create_task(payload: TaskCreate):
    with Session(engine) as db:
        values = payload.model_dump()
        values["end_date"] = values["end_date"] or values["date"]
        item = Task(**values)
        db.add(item)
        db.commit()
        db.refresh(item)
        return item


@app.patch("/api/tasks/{task_id}")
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


@app.delete("/api/tasks/{task_id}")
def delete_task(task_id: int):
    with Session(engine) as db:
        item = db.get(Task, task_id)
        if not item:
            raise HTTPException(404, "Task not found")
        db.delete(item)
        db.commit()
        return {"deleted": True}


@app.put("/api/tasks/{task_id}")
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
