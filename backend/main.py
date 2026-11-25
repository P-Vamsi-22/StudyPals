from datetime import datetime, timedelta, timezone
from typing import Optional
import os
import httpx
from dotenv import load_dotenv
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlmodel import SQLModel, Field, Session, create_engine, select
from sqlalchemy import JSON, Column, or_, text


load_dotenv(dotenv_path=Path(__file__).with_name(".env"))


DATABASE_URL = os.getenv("DATABASE_URL")
if not DATABASE_URL:
    raise RuntimeError("DATABASE_URL environment variable is required (Supabase PostgreSQL URI)")

# Supabase URIs starting with postgres:// must be postgresql:// for SQLAlchemy
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql://", 1)

engine = create_engine(
    DATABASE_URL,
    pool_pre_ping=True,
    pool_recycle=300,
    pool_size=10,
    max_overflow=20,
)


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def iso_utc(moment: datetime) -> str:
    # Fixed-width format so stored times sort correctly as text.
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f+00:00")


def parse_dt(value: str) -> datetime:
    # Old rows were saved without a zone by a UTC server, so a bare time is UTC.
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed


def calculate_session_xp(seconds: int) -> int:
    if seconds < 60:
        return 0
    return max(1, round(seconds / 300))


# XP rule: worked time earns XP once. A clock-in earns XP for its whole length.
# A Pomodoro or manual entry earns XP only for the part not already covered by a
# clock-in (so overlapping time isn't paid twice), and each finished Pomodoro adds
# a small focus bonus.
POMODORO_BONUS_XP = 2


def session_span(item, now: datetime):
    start = parse_dt(item.started_at)
    if item.ended_at:
        end = parse_dt(item.ended_at)
    elif item.mode == "Clock in":
        end = now
    else:
        end = start + timedelta(minutes=item.minutes or 0)
    return start, end


def clock_spans(items, now: datetime):
    return [session_span(item, now) for item in items if item.mode == "Clock in"]


def uncovered_seconds(start: datetime, end: datetime, spans) -> int:
    pieces = sorted(
        (max(a, start), min(b, end)) for a, b in spans if min(b, end) > max(a, start)
    )
    covered = 0.0
    current_start = current_end = None
    for a, b in pieces:
        if current_end is None or a > current_end:
            if current_end is not None:
                covered += (current_end - current_start).total_seconds()
            current_start, current_end = a, b
        else:
            current_end = max(current_end, b)
    if current_end is not None:
        covered += (current_end - current_start).total_seconds()
    return max(0, int((end - start).total_seconds() - covered))


def session_xp(item, spans, now: datetime) -> int:
    if item.mode == "Clock in":
        return calculate_session_xp(item.seconds or (item.minutes or 0) * 60)
    start, end = session_span(item, now)
    xp = calculate_session_xp(uncovered_seconds(start, end, spans))
    if item.mode == "Pomodoro":
        xp += POMODORO_BONUS_XP
    return xp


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
    goal: str = ""
    goal_done: Optional[bool] = None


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
    goal: str = ""


class GoalUpdate(BaseModel):
    ids: list[int]
    done: bool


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
    # The focus timer's plan and running set (subject, topic, rounds, phase, end time).
    plan: Optional[dict] = Field(default=None, sa_column=Column(JSON, nullable=True))


class PomodoroStateUpdate(BaseModel):
    running: bool
    paused: bool = False
    mode: str = "Focus"
    duration_seconds: int
    remaining_seconds: int
    started_at: Optional[str] = None
    preset_id: Optional[int] = None
    plan: Optional[dict] = None


# Group chat. A daily report is a chat message of kind "report" with its numbers in
# `report`. Reactions are stored as {emoji: [user ids]}.
CHAT_REACTIONS = {"👍", "🔥", "💪", "👏"}


class ChatMessage(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True)
    kind: str = "text"
    text: str = ""
    report: Optional[dict] = Field(default=None, sa_column=Column(JSON, nullable=True))
    reactions: dict = Field(default_factory=dict, sa_column=Column(JSON, nullable=False))
    deleted: bool = False
    created_at: str
    updated_at: str = Field(index=True)


class ChatCreate(BaseModel):
    user_id: int
    text: str


class ReportCreate(BaseModel):
    user_id: int
    report: dict


class ReactionToggle(BaseModel):
    user_id: int
    emoji: str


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
            sessions = db.exec(
                select(StudySession).where(StudySession.user_id == user.id)
            ).all()
            recalculated_xp = 0
            seen = set()
            now = utc_now()
            spans = clock_spans(sessions, now)
            for study_session in sessions:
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
                "plan": None,
            }
        if state.running and state.started_at:
            elapsed = max(0, int((utc_now() - parse_dt(state.started_at)).total_seconds()))
            state.remaining_seconds = max(0, state.duration_seconds - elapsed)
        return state


@app.put("/api/pomodoro-state/{user_id}")
def update_pomodoro_state(user_id: int, payload: PomodoroStateUpdate):
    with Session(engine) as db:
        state = db.get(PomodoroState, user_id)
        values = payload.model_dump()
        values["updated_at"] = utc_now().isoformat()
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


@app.get("/api/health")
def health():
    # For an uptime pinger (e.g. cron-job.org). Runs one tiny database query so the
    # ping also counts as database activity for Supabase.
    with Session(engine) as db:
        db.exec(select(User.id).limit(1)).first()
    return {"ok": True}


@app.get("/api/chat")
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


@app.post("/api/chat")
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


@app.post("/api/chat/report")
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


@app.post("/api/chat/{message_id}/react")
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


@app.delete("/api/chat/{message_id}")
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


@app.get("/api/reports")
def daily_reports(user_id: int, limit: int = 30):
    with Session(engine) as db:
        return db.exec(
            select(ChatMessage)
            .where(ChatMessage.user_id == user_id, ChatMessage.kind == "report", ChatMessage.deleted == False)  # noqa: E712
            .order_by(ChatMessage.id.desc())
            .limit(max(1, min(limit, 100)))
        ).all()


@app.get("/api/users")
def users():
    with Session(engine) as db:
        return db.exec(select(User).order_by(User.xp.desc())).all()


@app.get("/api/sessions")
def sessions(user_id: Optional[int] = None, since: Optional[str] = None):
    # since=YYYY-MM-DD returns only sessions still running or that ended on/after that
    # date, so the app doesn't download everyone's full history on every refresh.
    with Session(engine) as db:
        statement = select(StudySession)
        if user_id:
            statement = statement.where(StudySession.user_id == user_id)
        if since:
            day = since[:10]
            if len(day) != 10 or day[4] != "-" or day[7] != "-":
                raise HTTPException(400, "'since' must be YYYY-MM-DD")
            # Stored times all start with YYYY-MM-DDTHH:MM:SS, so comparing as text works.
            statement = statement.where(or_(StudySession.ended_at == None, StudySession.ended_at >= day))  # noqa: E711
        statement = statement.order_by(StudySession.started_at.desc())
        return db.exec(statement).all()


# All-time worked seconds per member (finished sessions, each moment counted once).
# Kept in memory and recalculated only after sessions change, so the Group cards
# don't need everyone's full history.
_worked_totals_cache = None


def invalidate_worked_totals():
    global _worked_totals_cache
    _worked_totals_cache = None


def union_seconds(spans) -> int:
    total = 0.0
    current_start = current_end = None
    for start, end in sorted(spans):
        if end <= start:
            continue
        if current_end is None or start > current_end:
            if current_end is not None:
                total += (current_end - current_start).total_seconds()
            current_start, current_end = start, end
        elif end > current_end:
            current_end = end
    if current_end is not None:
        total += (current_end - current_start).total_seconds()
    return int(total)


@app.get("/api/stats/worked")
def worked_totals():
    global _worked_totals_cache
    if _worked_totals_cache is None:
        with Session(engine) as db:
            rows = db.exec(select(StudySession).where(StudySession.ended_at != None)).all()  # noqa: E711
        now = utc_now()
        spans_by_user = {}
        for row in rows:
            try:
                spans_by_user.setdefault(row.user_id, []).append(session_span(row, now))
            except (TypeError, ValueError):
                continue
        _worked_totals_cache = {str(user): union_seconds(spans) for user, spans in spans_by_user.items()}
    return _worked_totals_cache


@app.post("/api/sessions")
def create_session(payload: SessionCreate):
    invalidate_worked_totals()
    with Session(engine) as db:
        item = StudySession(**payload.model_dump())
        db.add(item)
        user = db.get(User, payload.user_id)
        if user and not item.xp_awarded:
            user_clock_sessions = db.exec(select(StudySession).where(
                StudySession.user_id == payload.user_id,
                StudySession.mode == "Clock in",
            )).all()
            now = utc_now()
            earned_xp = session_xp(item, clock_spans(user_clock_sessions, now), now)
            user.xp += earned_xp
            item.xp_awarded = earned_xp > 0
            db.add(user)
        db.commit()
        db.refresh(item)
        invalidate_worked_totals()
        return item


@app.patch("/api/sessions/goal")
def update_goal(payload: GoalUpdate):
    with Session(engine) as db:
        updated = []
        for session_id in payload.ids:
            item = db.get(StudySession, session_id)
            if item:
                item.goal_done = payload.done
                db.add(item)
                updated.append(session_id)
        db.commit()
        return {"updated": updated}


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
            started_at=utc_now().isoformat(),
        )
        db.add(item)
        db.commit()
        db.refresh(item)
        return item


@app.post("/api/sessions/{session_id}/clock-out")
def clock_out(session_id: int):
    invalidate_worked_totals()
    with Session(engine) as db:
        item = db.get(StudySession, session_id)
        if not item:
            raise HTTPException(404, "Session not found")
        if item.ended_at:
            return item
        ended = utc_now()
        started = parse_dt(item.started_at)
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
        invalidate_worked_totals()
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
