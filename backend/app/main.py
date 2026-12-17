from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlmodel import Session, SQLModel, select

from app.core.database import engine
from app.core.utils import utc_now
from app.models import PomodoroPreset, StudySession, Subject, User
from app.routers import ai_chat, auth, chat, friends, health, pomodoros, sessions, subjects, syllabus, tasks
from app.services.xp import clock_spans, session_xp

app = FastAPI(title="StudyPals")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_origin_regex=r"https?://.*",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(ai_chat.router)
app.include_router(auth.router)
app.include_router(friends.router)
app.include_router(sessions.router)
app.include_router(tasks.router)
app.include_router(subjects.router)
app.include_router(pomodoros.router)
app.include_router(syllabus.router)
app.include_router(chat.router)
app.include_router(health.router)


@app.on_event("startup")
def startup():
    SQLModel.metadata.create_all(engine)
    # create_all doesn't add new columns to existing tables, so add them here.
    with engine.begin() as connection:
        connection.execute(text("ALTER TABLE studysession ADD COLUMN IF NOT EXISTS goal VARCHAR NOT NULL DEFAULT ''"))
        connection.execute(text("ALTER TABLE studysession ADD COLUMN IF NOT EXISTS goal_done BOOLEAN"))
        connection.execute(text("ALTER TABLE pomodorostate ADD COLUMN IF NOT EXISTS plan JSON"))
        # Indexes so "recent sessions" and per-member lookups stay fast as history grows.
        connection.execute(text("CREATE INDEX IF NOT EXISTS ix_studysession_user_id ON studysession (user_id)"))
        connection.execute(text("CREATE INDEX IF NOT EXISTS ix_studysession_ended_at ON studysession (ended_at)"))
    with Session(engine) as db:
        users = db.exec(select(User)).all()
        for user in users:
            user_sessions = db.exec(
                select(StudySession).where(StudySession.user_id == user.id)
            ).all()
            recalculated_xp = 0
            seen = set()
            now = utc_now()
            spans = clock_spans(user_sessions, now)
            for study_session in user_sessions:
                if study_session.ended_at:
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
                    recalculated_xp += session_xp(study_session, spans, now)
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
