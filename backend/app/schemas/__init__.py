from typing import Optional

from pydantic import BaseModel, ConfigDict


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


class SubjectCreate(BaseModel):
    user_id: int
    name: str
    description: str = ""


class PomodoroPresetCreate(BaseModel):
    user_id: int
    name: str
    subject: str = "General"
    topic: str = ""
    focus_minutes: int
    break_minutes: int
    sub_tasks: list[str] = []


class SyllabusProgressUpdate(BaseModel):
    checked_ids: list[str]


class PomodoroStateUpdate(BaseModel):
    running: bool
    paused: bool = False
    mode: str = "Focus"
    duration_seconds: int
    remaining_seconds: int
    started_at: Optional[str] = None
    preset_id: Optional[int] = None
    plan: Optional[dict] = None


class ChatCreate(BaseModel):
    user_id: int
    text: str


class ReportCreate(BaseModel):
    user_id: int
    report: dict


class ReactionToggle(BaseModel):
    user_id: int
    emoji: str


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: Optional[int] = None
    name: str
    email: str
    avatar: str
    xp: int = 0
    streak: int = 0


class StudySessionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: Optional[int] = None
    user_id: int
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


class GoalUpdateResponse(BaseModel):
    updated: list[int]


class TaskResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: Optional[int] = None
    user_id: int
    title: str
    subject: str
    date: str
    end_date: str
    start_time: str = ""
    end_time: str = ""
    done: bool = False


class SubjectResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: Optional[int] = None
    user_id: int
    name: str
    description: str = ""


class PomodoroPresetResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: Optional[int] = None
    user_id: int
    name: str
    subject: str
    topic: str
    focus_minutes: int
    break_minutes: int
    sub_tasks: list[str] = []


class SyllabusProgressResponse(BaseModel):
    checked_ids: list[str]


class PomodoroStateResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    user_id: Optional[int] = None
    running: bool
    paused: bool
    mode: str
    duration_seconds: int
    remaining_seconds: int
    started_at: Optional[str] = None
    preset_id: Optional[int] = None
    updated_at: Optional[str] = None
    plan: Optional[dict] = None


class GoogleConfigResponse(BaseModel):
    client_id: str


class HealthResponse(BaseModel):
    ok: bool


class ChatMessageResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: Optional[int] = None
    user_id: int
    kind: str = "text"
    text: str = ""
    report: Optional[dict] = None
    reactions: dict = {}
    deleted: bool = False
    created_at: str
    updated_at: str


class ChatMessagesResponse(BaseModel):
    messages: list[ChatMessageResponse]
    server_time: str


class DeleteResponse(BaseModel):
    deleted: bool


class FriendRequestCreate(BaseModel):
    user_id: int
    target_email: str


class FriendRequestRespond(BaseModel):
    user_id: int


class FriendshipResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    requester_id: int
    addressee_id: int
    status: str
    created_at: str
    updated_at: str


class FriendWithUserResponse(BaseModel):
    id: int
    user: UserResponse
    status: str
    created_at: str


class AiChatRequest(BaseModel):
    user_id: int
    message: str
    history: list[dict] = []


class AiChatResponse(BaseModel):
    reply: str
    tool_calls_made: list[str] = []
