# Spec: Task Management

## Problem

StudyPals members need to plan concrete daily/weekly work alongside study sessions. Without a lightweight task/checklist and calendar view, goals stay vague and it is hard to see what was planned versus completed.

## User stories

- As a member, I can create a task with subject, date range, and optional time so I can plan my study work.
- As a member, I can view tasks for a day or for my calendar so I know what to do.
- As a member, I can mark a task done/undone so I can track completion.
- As a member, I can edit or delete a task so I can fix plans.
- As a member, I can see checklist completion in my daily report so I can measure follow-through.

## Acceptance criteria

- `POST /api/tasks` creates a task with `user_id`, `title`, `subject`, `date`, optional `end_date`, and optional `start_time`/`end_time`.
- If `end_date` is omitted, it defaults to `date`.
- `GET /api/tasks` supports filtering by `date` and/or `user_id`.
- `PATCH /api/tasks/{task_id}` toggles `done`.
- `PUT /api/tasks/{task_id}` updates task fields.
- `DELETE /api/tasks/{task_id}` removes the task and returns a clear success response.
- Invalid/missing task IDs return 404 Problem Details.
- Task UI handles loading, empty, and error states; users can add, complete, edit, and remove tasks.
- Calendar view shows tasks on the appropriate date(s) and respects local date formatting.

## Non-functional requirements

- **Performance:** task list queries for a single user/day should return within 200 ms for normal usage.
- **Data integrity:** task dates/times are validated; `end_date` is not before `date`.
- **Security:** users may only read/mutate their own tasks (when auth is enforced).
- **Usability:** quick add/edit flows work on mobile-sized screens.
- **Accessibility:** task controls are keyboard-operable with labels and visible focus.

## Design

### Data model

`Task`:

| Field | Type | Notes |
| --- | --- | --- |
| `id` | int PK | |
| `user_id` | int FK -> user.id | indexed for per-user queries |
| `title` | string | required, trimmed, max length |
| `subject` | string | required |
| `date` | string (YYYY-MM-DD) | start date |
| `end_date` | string (YYYY-MM-DD) | defaults to `date` |
| `start_time` | string | optional (`HH:MM`) |
| `end_time` | string | optional (`HH:MM`) |
| `done` | bool | completion flag |

### API endpoints

- `GET /api/tasks?date=&user_id=` — list tasks.
- `POST /api/tasks` — create task.
- `PATCH /api/tasks/{task_id}` — toggle done.
- `PUT /api/tasks/{task_id}` — update task.
- `DELETE /api/tasks/{task_id}` — delete task.

Errors use RFC 9457 Problem Details. Future enhancement: pagination/range queries (`from`, `to`) for calendar month views.

### UI

- Checklist panel: today's tasks, quick add, done toggle, edit/delete actions.
- Calendar page: date selection and task list for selected day/range.
- Daily report integration: checklist totals (`done/total`) included in report stats.
- States: loading, empty (“No tasks for this day”), save/delete error feedback.

## Test plan

- Unit: date/time validation, `end_date` defaulting, title/subject normalization.
- Integration: create task persists and returns expected fields.
- Integration: list filters by date and user.
- Integration: toggle flips done state.
- Integration: update changes fields; invalid payload returns Problem Details.
- Integration: delete removes task; missing task returns 404.
- Auth matrix: user cannot read/update/delete another user's task.
- Frontend: add/toggle/edit/delete flows; loading/error/empty states; calendar date filtering.

## Tasks

- [ ] Extract task model/schema/router/service from `backend/main.py`.
- [ ] Add validation for date/time ranges and max lengths.
- [ ] Add ownership checks and authenticated user context.
- [ ] Add DB index on `(user_id, date)` for common queries.
- [ ] Add range query support for calendar views (`from`/`to`) if needed.
- [ ] Add backend unit/integration tests for CRUD and auth cases.
- [ ] Add frontend API client for tasks.
- [ ] Improve keyboard/accessibility behavior for task controls.

## Risks

- Client-supplied `user_id` is unsafe without server-side auth enforcement.
- Date-only strings can cause off-by-one-day bugs if timezone handling is inconsistent.
- No pagination/range limits could make calendar queries inefficient as data grows.
- Overlapping edit/delete actions may produce stale UI without refresh/optimistic update handling.
