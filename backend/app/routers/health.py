from fastapi import APIRouter
from sqlmodel import Session, select

from app.core.database import engine
from app.models import User
from app.schemas import HealthResponse

router = APIRouter()


@router.get("/api/health", response_model=HealthResponse)
def health():
    # For an uptime pinger (e.g. cron-job.org). Runs one tiny database query so the
    # ping also counts as database activity for Supabase.
    with Session(engine) as db:
        db.exec(select(User.id).limit(1)).first()
    return {"ok": True}
