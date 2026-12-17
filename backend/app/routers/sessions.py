from typing import Optional

from fastapi import APIRouter, HTTPException
from sqlalchemy import or_
from sqlmodel import Session, select

from app.core.database import engine
from app.core.utils import parse_dt, utc_now
from app.models import PomodoroState, StudySession, User
from app.schemas import (
    GoalUpdate,
    GoalUpdateResponse,
    PomodoroStateResponse,
    PomodoroStateUpdate,
    SessionCreate,
    StudySessionResponse,
)
from app.services.sessions import get_worked_totals, invalidate_worked_totals
from app.services.xp import calculate_session_xp, clock_spans, session_xp

router = APIRouter()


@router.get("/api/pomodoro-state/{user_id}", response_model=PomodoroStateResponse)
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


@router.put("/api/pomodoro-state/{user_id}", response_model=PomodoroStateResponse)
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


@router.get("/api/sessions", response_model=list[StudySessionResponse])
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


@router.get("/api/stats/worked", response_model=dict[str, int])
def worked_totals(user_id: int | None = None):
    totals = get_worked_totals()
    if user_id is None:
        return totals
    from app.routers.friends import get_friend_user_ids
    with Session(engine) as db:
        visible_ids = get_friend_user_ids(db, user_id)
    return {k: v for k, v in totals.items() if int(k) in visible_ids}


@router.post("/api/sessions", response_model=StudySessionResponse)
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


@router.patch("/api/sessions/goal", response_model=GoalUpdateResponse)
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


@router.post("/api/sessions/clock-in", response_model=StudySessionResponse)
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


@router.post("/api/sessions/{session_id}/clock-out", response_model=StudySessionResponse)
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
