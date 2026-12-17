from typing import Optional

from sqlalchemy import JSON, Column
from sqlmodel import Field, SQLModel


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


class Subject(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id")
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


class SyllabusProgress(SQLModel, table=True):
    user_id: int = Field(primary_key=True, foreign_key="user.id")
    checked_ids: list[str] = Field(default=[], sa_column=Column(JSON, nullable=False))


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


class Friendship(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    requester_id: int = Field(foreign_key="user.id", index=True)
    addressee_id: int = Field(foreign_key="user.id", index=True)
    status: str = "pending"
    created_at: str
    updated_at: str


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
