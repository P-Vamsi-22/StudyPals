# Spec: Group Chat and Daily Reports

## Problem

StudyPals is used by a small study group that needs lightweight accountability and encouragement. Without a shared space, members cannot easily see daily progress, ask quick questions, or post end-of-day summaries. External chat apps split context away from study data.

## User stories

- As a member, I can send a text message to the group so I can communicate quickly.
- As a member, I can view recent messages and poll for updates so I stay in sync.
- As a member, I can react to messages with a small set of emojis so I can acknowledge others without noise.
- As a member, I can delete my own message so I can correct mistakes.
- As a member, I can post a daily report (worked/focused time, pomodoros, topics, goals/checklist summary, notes, tomorrow plan) so the group sees my progress.
- As a member, I can update my daily report for the same day so I don't create duplicates.
- As a member, I can view my recent daily reports so I can reflect on consistency.

## Acceptance criteria

- `GET /api/chat` returns messages (latest batch, or changes since a timestamp) and a `server_time` cursor.
- `POST /api/chat` creates a text message for a valid user; empty or over-limit messages are rejected with Problem Details errors.
- `POST /api/chat/report` creates or updates a daily report message for the same user and report date.
- `POST /api/chat/{message_id}/react` toggles an allowed reaction for a user; unknown reactions are rejected.
- `DELETE /api/chat/{message_id}?user_id=` soft-deletes only the author's own message; deleting others returns 403.
- Deleted messages do not expose original text/report content.
- Chat UI shows loading/error states, groups messages by day, distinguishes own messages, and displays report cards.
- Polling only runs when appropriate (visible tab; faster when chat open, slower when closed) and merges updates without duplicating messages.
- Daily report modal prefills stats and allows posting/updating the day's report.

## Non-functional requirements

- **Performance:** chat poll responses should be small (delta via `since`) and return within 500 ms under normal group load.
- **Consistency:** one report per user per day; repost updates the existing report.
- **Security:** validate user identity/ownership for delete and report actions; sanitize/limit message length (max 2000 chars).
- **Reliability:** polling tolerates transient failures and retries; UI shows reconnecting/error state.
- **Privacy:** messages are visible only to authenticated group members (when full auth is enforced).
- **Auditability:** message edits/deletes are represented by server state (`deleted`, `updated_at`).

## Design

### Data model

`ChatMessage`:

| Field | Type | Notes |
| --- | --- | --- |
| `id` | int PK | |
| `user_id` | int FK -> user.id | indexed |
| `kind` | string | `text` or `report` |
| `text` | string | message text / report notes |
| `report` | JSON nullable | structured daily report payload |
| `reactions` | JSON object | `{emoji: [user_id, ...]}` |
| `deleted` | bool | soft delete |
| `created_at` | string UTC | |
| `updated_at` | string UTC | indexed; used for delta polling |

Allowed reactions: `👍`, `🔥`, `💪`, `👏` (current set).

### API endpoints

- `GET /api/chat?since=&limit=` — list messages or delta updates.
- `POST /api/chat` — send text message.
- `POST /api/chat/report` — create/update daily report.
- `POST /api/chat/{message_id}/react` — toggle reaction.
- `DELETE /api/chat/{message_id}?user_id=` — soft-delete own message.
- `GET /api/reports?user_id=&limit=` — list user's report messages.

Errors use RFC 9457 Problem Details.

### UI

- Chat panel/widget: message list, composer, reaction picker, delete action for own messages.
- Daily report modal: auto-filled stats (worked/focused/pomodoros/topics/goals/tasks), notes, tomorrow plan, post/update action.
- Member/profile view: recent daily report cards.
- States: loading, empty (“No messages yet”), send failure, polling/retry error.

## Test plan

- Unit: message validation (empty/length), reaction allowlist, report-date normalization.
- Integration: send message stores trimmed text and timestamps.
- Integration: report upsert updates same-day report instead of duplicating.
- Integration: reaction toggle adds/removes user ID.
- Integration: delete only by author; deleted content is blanked.
- Integration: chat `since` returns new/updated messages with overlap handling.
- Auth matrix: unauthenticated/other-user mutation attempts rejected.
- Frontend: chat renders loading/empty/error; send/react/delete flows update UI; report modal posts and closes on success.

## Tasks

- [ ] Extract chat/report models, schemas, router, and service from `backend/main.py`.
- [ ] Add Problem Details responses for validation/auth/conflict cases.
- [ ] Add ownership checks and real auth (replace trusted `user_id` in payload/query where appropriate).
- [ ] Add indexes/constraints supporting report lookup (`user_id`, `kind`, date strategy).
- [ ] Add pagination/cursor strategy for older chat history.
- [ ] Add backend tests for message/report/reaction/delete flows.
- [ ] Add frontend API client for chat endpoints.
- [ ] Add accessibility pass for chat composer, reaction controls, and modal.

## Risks

- Trusting client-supplied `user_id` enables impersonation until real auth is enforced.
- Polling can cause redundant load if intervals/cursors are mismanaged.
- Report date boundaries (4 AM study-day rule) can confuse users if UI/server disagree.
- Soft-delete or reaction merge bugs may leak deleted content or lose reactions.
- Unbounded chat history growth requires pagination/retention strategy.
