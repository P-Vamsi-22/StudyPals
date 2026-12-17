"""Read-only StudyPals data tools and Gemini function-calling loop."""

from __future__ import annotations

import json
import re
import threading
import time
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import text as sql_text
from sqlmodel import select


SYSTEM_PROMPT = """You are StudyBuddy, an AI study assistant for StudyPals, a GATE exam preparation tracker.
Use tools for questions about the user's real study data. Be encouraging and honest, use specific numbers, compare friends respectfully, and keep answers to 2-3 short paragraphs. For general GATE questions, answer from your knowledge. Never claim data the tools did not return."""
MODEL = "gemini-3.5-flash"
MAX_TOOL_ROUNDS = 8
MAX_MESSAGES_PER_HOUR = 20
_message_times: dict[int, list[float]] = defaultdict(list)
_rate_lock = threading.Lock()


def _duration_seconds(item) -> int:
    if item.seconds:
        return max(0, item.seconds)
    return max(0, item.minutes or 0) * 60


def _session_date(item) -> date:
    return datetime.fromisoformat(item.started_at.replace("Z", "+00:00")).date()


def _week_start(today: date | None = None) -> date:
    today = today or date.today()
    return today - timedelta(days=today.weekday())


def _friend_ids(db, Friendship, user_id: int) -> set[int]:
    links = db.exec(select(Friendship).where(
        ((Friendship.requester_id == user_id) | (Friendship.addressee_id == user_id)),
        Friendship.status == "accepted",
    )).all()
    return {
        link.addressee_id if link.requester_id == user_id else link.requester_id
        for link in links
    }


def _rate_limit(user_id: int) -> None:
    now = time.monotonic()
    with _rate_lock:
        recent = [stamp for stamp in _message_times[user_id] if now - stamp < 3600]
        if len(recent) >= MAX_MESSAGES_PER_HOUR:
            raise HTTPException(429, "StudyBuddy is limited to 20 messages per hour")
        recent.append(now)
        _message_times[user_id] = recent


def _tool_catalog(db, user_id: int, models: dict, gemini_client, types):
    User = models["User"]
    SessionModel = models["StudySession"]
    Task = models["Task"]
    Subject = models["Subject"]
    Preset = models["PomodoroPreset"]
    Syllabus = models["SyllabusProgress"]
    Friendship = models["Friendship"]

    def sessions(days: int = 7, subject: str | None = None):
        cutoff = (datetime.now(timezone.utc) - timedelta(days=max(1, min(days, 365)))).isoformat()
        statement = select(SessionModel).where(SessionModel.user_id == user_id, SessionModel.started_at >= cutoff)
        if subject:
            statement = statement.where(SessionModel.subject == subject)
        rows = db.exec(statement.order_by(SessionModel.started_at)).all()
        return [{"date": item.started_at, "subject": item.subject, "topic": item.topic,
                 "duration_minutes": round(_duration_seconds(item) / 60, 1), "notes": item.goal or ""}
                for item in rows]

    def daily_breakdown(days: int = 7):
        output = {}
        for item in sessions(days):
            key = item["date"][:10]
            output[key] = round(output.get(key, 0) + item["duration_minutes"] / 60, 2)
        return output

    def subject_stats(subject: str | None = None):
        rows = db.exec(select(SessionModel).where(SessionModel.user_id == user_id)).all()
        totals = {}
        for item in rows:
            if subject and item.subject.lower() != subject.lower():
                continue
            group = totals.setdefault(item.subject or "General", {"total_hours": 0.0, "session_count": 0})
            group["total_hours"] += _duration_seconds(item) / 3600
            group["session_count"] += 1
        return {name: {"total_hours": round(value["total_hours"], 2), "session_count": value["session_count"],
                       "avg_duration_minutes": round(value["total_hours"] * 60 / value["session_count"], 1)}
                for name, value in totals.items()}

    def streak_info():
        rows = db.exec(select(SessionModel).where(SessionModel.user_id == user_id)).all()
        days = sorted({_session_date(item) for item in rows})
        if not days:
            return {"current_streak_days": 0, "best_streak_days": 0, "total_active_days": 0}
        best = run = 1
        for previous, current in zip(days, days[1:]):
            run = run + 1 if current == previous + timedelta(days=1) else 1
            best = max(best, run)
        today = date.today()
        current = 0
        cursor = today if today in days else today - timedelta(days=1)
        day_set = set(days)
        while cursor in day_set:
            current += 1
            cursor -= timedelta(days=1)
        return {"current_streak_days": current, "best_streak_days": best, "total_active_days": len(days)}

    def hours_for(user: int, start: date, end: date):
        rows = db.exec(select(SessionModel).where(SessionModel.user_id == user)).all()
        rows = [item for item in rows if start <= _session_date(item) < end]
        return {"hours": round(sum(_duration_seconds(item) for item in rows) / 3600, 2), "sessions": len(rows),
                "subjects": sorted({item.subject for item in rows if item.subject})}

    def compare_friend(friend_name: str):
        friend_ids = _friend_ids(db, Friendship, user_id)
        friends = db.exec(select(User).where(User.id.in_(friend_ids))).all() if friend_ids else []
        friend = next((item for item in friends if friend_name.lower() in item.name.lower()), None)
        if not friend:
            return {"error": "No accepted friend matches that name."}
        start = _week_start()
        end = start + timedelta(days=7)
        return {"friend": friend.name, "you": hours_for(user_id, start, end),
                "friend_stats": hours_for(friend.id, start, end), "week_start": start.isoformat()}

    def pomodoro_stats(days: int = 7):
        rows = [item for item in sessions(days) if item["topic"] is not None]
        all_sessions = db.exec(select(SessionModel).where(SessionModel.user_id == user_id)).all()
        cutoff = datetime.now(timezone.utc) - timedelta(days=max(1, min(days, 365)))
        pomodoros = [item for item in all_sessions if item.mode == "Pomodoro" and _session_date(item) >= cutoff.date()]
        minutes = sum(_duration_seconds(item) for item in pomodoros) / 60
        return {"total_pomodoros": len(pomodoros), "total_focus_minutes": round(minutes, 1),
                "avg_session_length": round(minutes / len(pomodoros), 1) if pomodoros else 0}

    def weekly_summary():
        start = _week_start()
        return {"this_week": hours_for(user_id, start, start + timedelta(days=7)),
                "last_week": hours_for(user_id, start - timedelta(days=7), start)}

    def rank_among_friends():
        start = _week_start()
        friend_ids = _friend_ids(db, Friendship, user_id)
        members = db.exec(select(User).where(User.id.in_(friend_ids | {user_id}))).all()
        ranking = [{"name": item.name, **hours_for(item.id, start, start + timedelta(days=7))} for item in members]
        return sorted(ranking, key=lambda item: item["hours"], reverse=True)

    def recommendations():
        stats = subject_stats()
        coverage = syllabus_coverage()
        ordered = sorted(stats.items(), key=lambda entry: entry[1]["total_hours"])
        return {"lowest_study_time_subjects": [{"subject": name, **value} for name, value in ordered[:3]],
                "syllabus_coverage": coverage,
                "suggestion": "Prioritize a high-weight subject with low study time, then mark topics complete as you review them."}

    def peak_hours(days: int = 14):
        rows = db.exec(select(SessionModel).where(SessionModel.user_id == user_id)).all()
        cutoff = date.today() - timedelta(days=max(1, min(days, 365)))
        hours = {}
        for item in rows:
            if _session_date(item) >= cutoff:
                hour = datetime.fromisoformat(item.started_at.replace("Z", "+00:00")).hour
                hours[hour] = hours.get(hour, 0) + _duration_seconds(item)
        return {"hours_by_day_hour": hours, "most_productive_hour": max(hours, key=hours.get) if hours else None}

    def task_progress(days: int = 7):
        cutoff = (date.today() - timedelta(days=max(1, min(days, 365)))).isoformat()
        rows = db.exec(select(Task).where(Task.user_id == user_id, Task.date >= cutoff)).all()
        by_subject = {}
        for item in rows:
            group = by_subject.setdefault(item.subject or "General", {"created": 0, "completed": 0})
            group["created"] += 1
            group["completed"] += int(item.done)
        return {"tasks_created": len(rows), "tasks_completed": sum(item.done for item in rows),
                "completion_rate": round(100 * sum(item.done for item in rows) / len(rows), 1) if rows else 0,
                "by_subject": by_subject}

    def syllabus_coverage():
        progress = db.get(Syllabus, user_id)
        checked = len(progress.checked_ids or []) if progress else 0
        return {"checked_topic_count": checked, "total_topics": None,
                "note": "The current database stores checked topic IDs but has no per-subject topic totals."}

    def flexible_query(question: str):
        table_names = ["studysession", "task", "subject", "pomodoropreset", "syllabusprogress"]
        schema_text = (
            "studysession(id,user_id,subject,topic,mode,minutes,seconds,started_at,ended_at,goal,goal_done); "
            "task(id,user_id,title,subject,date,end_date,done); subject(id,user_id,name,description); "
            "pomodoropreset(id,user_id,name,subject,topic,focus_minutes,break_minutes,sub_tasks); "
            "syllabusprogress(user_id,checked_ids)"
        )
        prompt = (f"Given schema {schema_text}, write one SQLite/PostgreSQL compatible SELECT query answering: {question}. "
                  "Include user_id in the result. Return only SQL and bind the current user using :user_id.")
        generated = gemini_client.models.generate_content(model=MODEL, contents=prompt)
        sql = (generated.text or "").strip().strip("`")
        sql = re.sub(r"^sql\s*", "", sql, flags=re.I).strip()
        if not re.match(r"^select\b", sql, flags=re.I) or ";" in sql or "--" in sql or "/*" in sql:
            return {"error": "Could not form a safe read-only query."}
        if re.search(r"\b(insert|update|delete|drop|alter|create|pragma|attach|union)\b", sql, flags=re.I):
            return {"error": "The generated query was not read-only."}
        used_tables = re.findall(r"\b(?:from|join)\s+([a-z_][a-z0-9_]*)", sql, flags=re.I)
        if not used_tables or any(name.lower() not in table_names for name in used_tables):
            return {"error": "The query referenced a table outside the approved study data."}
        # Apply the user filter outside the generated query so an accidental OR
        # clause or missing predicate cannot return another user's rows.
        scoped_sql = f"SELECT * FROM ({sql}) AS scoped_result WHERE scoped_result.user_id = :user_id LIMIT 50"
        rows = db.exec(sql_text(scoped_sql), {"user_id": user_id}).mappings().all()
        return [dict(row) for row in rows]

    functions = {
        "get_my_sessions": sessions,
        "get_daily_breakdown": daily_breakdown,
        "get_subject_stats": subject_stats,
        "get_streak_info": streak_info,
        "compare_with_friend": compare_friend,
        "get_pomodoro_stats": pomodoro_stats,
        "get_weekly_summary": weekly_summary,
        "get_rank_among_friends": rank_among_friends,
        "get_recommendations": recommendations,
        "get_peak_hours": peak_hours,
        "get_task_progress": task_progress,
        "get_syllabus_coverage": syllabus_coverage,
        "flexible_query": flexible_query,
    }
    optional_int = {"type": "INTEGER"}
    declarations = [
        ("get_my_sessions", "Get the user's sessions for a recent number of days", {"days": optional_int, "subject": {"type": "STRING"}}),
        ("get_daily_breakdown", "Get hours studied for each date", {"days": optional_int}),
        ("get_subject_stats", "Get total hours and session counts by subject", {"subject": {"type": "STRING"}}),
        ("get_streak_info", "Get current and best study streak information", {}),
        ("compare_with_friend", "Compare weekly study with an accepted friend by name", {"friend_name": {"type": "STRING"}}),
        ("get_pomodoro_stats", "Get Pomodoro counts and focus minutes", {"days": optional_int}),
        ("get_weekly_summary", "Compare this week's and last week's study", {}),
        ("get_rank_among_friends", "Rank the user and accepted friends by study hours this week", {}),
        ("get_recommendations", "Recommend study focus from subjects and syllabus completion", {}),
        ("get_peak_hours", "Find the most productive study hours", {"days": optional_int}),
        ("get_task_progress", "Summarize task completion", {"days": optional_int}),
        ("get_syllabus_coverage", "Summarize checked syllabus topics", {}),
        ("flexible_query", "Answer a data question not covered by the other tools using a scoped read-only query", {"question": {"type": "STRING"}}),
    ]
    tool_declarations = [types.FunctionDeclaration(
        name=name,
        description=description,
        parameters={"type": "OBJECT", "properties": props},
    ) for name, description, props in declarations]
    return functions, types.Tool(function_declarations=tool_declarations)


def generate_study_reply(db, user_id: int, message: str, history: list[dict], models: dict, api_key: str):
    if not api_key:
        raise HTTPException(503, "StudyBuddy is not configured")
    _rate_limit(user_id)
    try:
        from google import genai
        from google.genai import types
    except ImportError as error:
        raise HTTPException(503, "Install the google-genai backend dependency") from error

    client = genai.Client(api_key=api_key)
    functions, tool = _tool_catalog(db, user_id, models, client, types)
    contents = []
    for item in history[-12:]:
        role = "model" if item.get("role") == "assistant" else "user"
        content = str(item.get("content") or "")[:3000]
        if content:
            contents.append(types.Content(role=role, parts=[types.Part(text=content)]))
    contents.append(types.Content(role="user", parts=[types.Part(text=message[:2000])]))
    calls_made = []

    try:
        for _ in range(MAX_TOOL_ROUNDS):
            response = client.models.generate_content(
                model=MODEL,
                contents=contents,
                config=types.GenerateContentConfig(system_instruction=SYSTEM_PROMPT, tools=[tool]),
            )
            candidate = response.candidates[0]
            contents.append(candidate.content)
            pending = [part.function_call for part in candidate.content.parts if part.function_call]
            if not pending:
                reply = " ".join(part.text for part in candidate.content.parts if part.text).strip()
                if not reply:
                    raise HTTPException(502, "StudyBuddy returned an empty response")
                return {"reply": reply, "tool_calls_made": calls_made}

            function_parts = []
            for call in pending:
                function = functions.get(call.name)
                if function is None:
                    result = {"error": "Unknown tool"}
                else:
                    try:
                        result = function(**dict(call.args or {}))
                    except Exception as error:
                        result = {"error": f"Tool failed: {type(error).__name__}"}
                    calls_made.append(call.name)
                function_parts.append(types.Part(function_response=types.FunctionResponse(
                    name=call.name,
                    response={"result": result},
                )))
            contents.append(types.Content(role="user", parts=function_parts))
    except HTTPException:
        raise
    except Exception as error:
        import traceback; traceback.print_exc()
        raise HTTPException(502, f"StudyBuddy error: {type(error).__name__}: {error}") from error
    return {"reply": "I gathered some study information, but need a narrower question to finish.", "tool_calls_made": calls_made}
