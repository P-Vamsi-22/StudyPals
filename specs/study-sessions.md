# Spec: Study Sessions

## Problem

GATE aspirants in the StudyPals group need a reliable way to record focused study time and understand whether they are actually doing the work they planned. Manual memory is inconsistent, and ad-hoc timers do not connect study time to subjects, goals, XP, or group accountability.

## User stories

- As a member, I can start and stop a study session (clock-in/pomodoro/manual entry) so my study time is recorded accurately.
- As a member, I can tag a session with a subject, topic, and mode so I can analyze where my time went.
- As a member, I can attach a goal to a session and mark it done/not done so I can track planned vs. actual work.
- As a member, I can see my recent sessions and totals so I can review my effort.
- As a group member, I can contribute session time to XP/leaderboard stats so the group can stay motivated.
- As a user, I get clear errors when a session action is invalid (e.g., double clock-in, missing session) so I know how to fix it.

## Acceptance criteria

- A user can create a session with `user_id`, `subject`, `topic`, `mode`, `minutes`, `started_at`, and optional `ended_at`/`goal`.
- A user can clock in; the system creates an active session with no `ended_at`.
- A user cannot clock in when they already have an active session; the API returns a conflict (Problem Details error).
- A user can clock out of an active session; the system sets `ended_at`, computes seconds/minutes, and awards XP once.
- Session XP calculation does not double-count overlapping worked time (clock-in coverage takes precedence for overlap rules as currently defined).
- A user can mark one or more sessions' goals as done/not done.
- Session list endpoint supports filtering by `user_id` and `since=YYYY-MM-DD` for recent-history views.
- Invalid `since` values return a 400 Problem Details response.
- Session responses include the stored session fields needed by the UI (including `seconds`, `ended_at`, `goal`, `goal_done`, `xp_awarded`).
- Existing session history remains readable after schema changes (migrations/backfill as needed).

## Non-functional requirements

- **Performance:** recent session fetch (e.g., last 90 days) should respond within 500 ms for typical group usage.
- **Consistency:** XP is awarded once per eligible session; recalculation/awards must be idempotent.
- **Reliability:** active clock-in state survives page refresh via server state.
- **Security:** users may only create/update their own sessions; unauthenticated/unauthorized requests are rejected.
- **Observability:** log session create/clock-in/clock-out failures with request context (no secrets).
- **Time zones:** store timestamps in UTC; UI renders in local time.

## Design

### Data model

`StudySession` (existing):

| Field | Type | Notes |
| --- | --- | --- |
| `id` | int PK | |
| `user_id` | int FK -> user.id | indexed |
| `subject` | string | required |
| `topic` | string | required |
| `mode` | string | `Pomodoro`, `Clock in`, manual/other |
| `minutes` | int | whole minutes |
| `seconds` | int | precise duration |
| `started_at` | string/datetime UTC | required |
| `ended_at` | string/datetime UTC nullable | null while clock-in active |
| `xp_awarded` | bool | prevents double-award |
| `goal` | string | optional |
| `goal_done` | bool nullable | null until evaluated |

Related: `User.xp`, `User.streak` (streak rules defined separately), `PomodoroState` for timer UI state.

### API endpoints

- `GET /api/sessions?user_id=&since=YYYY-MM-DD` — list sessions (recent filter supported).
- `POST /api/sessions` — create/log a completed or manual session.
- `POST /api/sessions/clock-in` — start active clock-in session.
- `POST /api/sessions/{session_id}/clock-out` — end active clock-in session.
- `PATCH /api/sessions/goal` — mark goal done/not done for session IDs.
- `GET /api/stats/worked` — aggregate worked seconds per user (cached/invalidation on change).

Errors use RFC 9457 Problem Details.

### UI

- Dashboard/focus page: timer controls, subject/topic selection, goal input, start/stop clock-in.
- Session history: recent sessions with duration, mode, subject/topic, goal status.
- Calendar/heatmap drill-down: clicking a day shows sessions for that day.
- States: loading skeleton/spinner, empty (“No sessions yet”), error with retry.

## Test plan

- Unit: `session_seconds`, overlap/`secondsBetween`, `workSummary`/work-kind precedence, XP calculation (including overlap and pomodoro bonus rules).
- Unit: `since` date parsing/validation.
- Integration: create session awards XP once; duplicate XP award does not occur on repeated processing.
- Integration: clock-in creates active session; second clock-in returns 409 Problem Details.
- Integration: clock-out computes duration and sets `ended_at`.
- Integration: goal patch updates only requested sessions.
- Integration: sessions `since` filter returns active/recent sessions only.
- Auth/ownership: user cannot clock out or modify another user's session.
- Frontend: timer/session list renders loading/error/empty/success states.

## Tasks

- [ ] Extract session models/schemas/router/service from `backend/main.py`.
- [ ] Add Problem Details error handler/responses.
- [ ] Add/confirm DB indexes for `studysession.user_id` and `ended_at`.
- [ ] Add Alembic migration setup for future schema changes.
- [ ] Implement/verify ownership checks for session mutations.
- [ ] Add backend unit/integration tests for session timing and XP rules.
- [ ] Add frontend API client wrapper for session endpoints.
- [ ] Add UI tests for key session flows.

## Risks

- Timezone/UTC parsing bugs can miscount durations or place sessions on the wrong day.
- XP double-counting or missed awards can erode trust; rules must be well-tested.
- Overlap logic is subtle; refactors may change totals.
- Long session history can slow dashboard queries without pagination/indexes.
- Concurrent clock-in requests may create duplicate active sessions without DB constraint/transaction guard.
