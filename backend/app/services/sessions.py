from sqlmodel import Session, select

from app.core.database import engine
from app.core.utils import utc_now
from app.models import StudySession
from app.services.xp import session_span, union_seconds

# All-time worked seconds per member (finished sessions, each moment counted once).
# Kept in memory and recalculated only after sessions change, so the Group cards
# don't need everyone's full history.
_worked_totals_cache = None


def invalidate_worked_totals():
    global _worked_totals_cache
    _worked_totals_cache = None


def get_worked_totals() -> dict[str, int]:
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
