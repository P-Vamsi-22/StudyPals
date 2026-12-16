from datetime import datetime, timedelta

from app.core.utils import parse_dt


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
