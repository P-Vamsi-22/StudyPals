# Coding Standards

These standards apply to StudyPals (FastAPI + SQLModel backend, React + Vite frontend). They are designed to keep the codebase small-team friendly, secure, and easy to evolve.

## 1. Python style

- Target **Python 3.12+**.
- Use type hints for function parameters, return values, and non-trivial locals.
- Prefer small, pure functions; keep side effects (DB writes, network calls) explicit.
- Use `snake_case` for functions/variables/modules, `PascalCase` for classes, `UPPER_SNAKE_CASE` for constants.
- Avoid wildcard imports and duplicated utility logic.
- Keep modules focused. As the backend grows, move code out of `backend/main.py` into:
  - `backend/app/routers/` — HTTP routing only (thin controllers)
  - `backend/app/services/` — business logic and orchestration
  - `backend/app/models/` — SQLModel table models
  - `backend/app/schemas/` — Pydantic request/response schemas
  - `backend/app/core/` — settings, database, security, shared utilities
- Docstrings/comments should explain *why*, not restate obvious code.

## 2. API design

- Use **nouns for resources** and HTTP methods for actions:
  - `GET /api/sessions`, `POST /api/sessions`, `PATCH /api/sessions/{id}`
  - Avoid verb-only paths except true actions with no clear resource (e.g., `/api/auth/google`).
- Keep routers thin: parse/validate input, call a service, return a typed response.
- Validate all request bodies/query params with **Pydantic/SQLModel** schemas.
- Use explicit `response_model` (or typed return annotations) for endpoints.
- Use consistent JSON shapes. For collections, return either a plain list (current style) or an object with pagination metadata; do not mix styles within the same API area.
- **Pagination:** list endpoints that can grow should accept `limit` and `offset` (or cursor) and document defaults/max limits. Example: `GET /api/chat?limit=200&since=...`.
- **Errors (RFC 9457 Problem Details):** API errors should return a Problem Details JSON object with at least:
  - `type` (URI or `about:blank`)
  - `title` (short human-readable summary)
  - `status` (HTTP status code)
  - `detail` (specific message)
  - `instance` (request path / error instance)
  Add `errors`/field details for validation failures when useful. Do not leak stack traces or secrets.
- Use appropriate status codes: `200/201` success, `400` bad input, `401` unauthenticated, `403` forbidden, `404` not found, `409` conflict, `422` validation (or Problem Details equivalent), `500` unexpected.

## 3. Database

- Use **SQLModel/SQLAlchemy** sessions; do not build SQL from untrusted strings.
- Keep transactions explicit. Commit once per logical operation; roll back on failure.
- Avoid N+1 queries. Prefer filtered queries (`where`, `in_`, joins) over loading all rows and filtering in Python.
- Add indexes for columns used in frequent filters/sorts/joins (e.g., `user_id`, timestamps, foreign keys).
- **Migrations:** use **Alembic** for schema changes once the project moves beyond bootstrap. Migration rules:
  - Every schema change ships with a migration.
  - Migrations must be reviewed before deploy.
  - Make migrations backward-compatible when possible (add columns nullable/defaulted, backfill, then tighten).
  - Never edit a deployed migration; create a new one.
- Keep model changes and data backfills separate when risk is high.
- Prefer UTC timestamps in storage (`datetime` with timezone / ISO-8601 UTC strings consistently).

## 4. Frontend

- Use **React 19** with functional components and hooks.
- Keep components small and focused. Separate:
  - **UI components** (rendering/interaction)
  - **state/data hooks** (fetching, polling, derived state)
  - **API client layer** (URL building, request/response handling, error mapping)
- Do not scatter raw `fetch` calls across presentational components; centralize API calls.
- Handle **loading, error, and empty states** for every async view.
- Keep forms accessible: labels, keyboard navigation, focus management for dialogs/modals, and clear validation messages.
- **Accessibility:** semantic HTML first (`button`, `label`, `nav`, headings), visible focus, sufficient contrast, `aria-*` only when needed, and images/icons with appropriate alt/labels.
- Keep styling consistent with existing app patterns; prefer reusable CSS classes/variables over one-off inline styles.
- Use Vite env vars (`VITE_*`) for client config; never expose server secrets to the frontend.

## 5. Security

- **Never commit secrets.** Keep credentials in `.env` files (gitignored) and document required keys in `.env.example`.
- **Auth:** verify Google ID tokens server-side; trust user identity only after verification.
- **Authorization:** enforce object ownership/permissions on every mutating and user-specific read endpoint (e.g., a user can only modify their own tasks/messages unless explicitly allowed).
- Plan for **JWT/session hardening** when moving beyond demo flows (expiry, refresh/rotation, revocation as needed).
- Validate and bound untrusted input (lengths, enums, dates, IDs, pagination limits).
- Use parameterized DB queries via ORM; escape/encode output appropriately.
- Configure CORS narrowly for production (known origins, not `*` credentials).
- Run **gitleaks** (or equivalent secret scanning) locally/CI before merging.
- Do not log tokens, passwords, or full sensitive payloads.

## 6. Testing

Follow the test pyramid:

- **Unit tests (most):** pure logic (XP/time calculations, validators, date/overlap rules).
- **Integration tests:** API + DB behavior (FastAPI TestClient/httpx + test database/transaction rollback).
- **E2E/smoke (few):** critical user flows (login, start/stop session, create task, post report).

Standards:

- Target **80%+ line coverage** for backend logic/services over time; prioritize meaningful assertions over raw percentage.
- Every bug fix should include a regression test.
- Include an **auth matrix** for protected endpoints: unauthenticated, wrong user, correct user, and invalid/expired token cases.
- Test validation failures and Problem Details error shapes.
- Frontend: component tests for key UI states (loading/error/empty/success) and critical interactions.
- Run tests and lint before opening/merging a PR.

## 7. Git conventions

- Branches: `feature/<short-topic>`, `fix/<short-topic>`, `chore/<short-topic>`, `docs/<short-topic>`.
- Use **Conventional Commits**:
  - `feat: add pomodoro preset editing`
  - `fix: prevent duplicate clock-in sessions`
  - `docs: add coding standards`
  - `test: cover session overlap XP rules`
  - `refactor: extract session service`
- Keep commits small and focused; avoid mixing refactors with behavior changes unless necessary.
- PRs should include: what/why, test evidence, screenshots for UI changes, migration notes, and AI-usage note when applicable.
- Do not force-push shared branches unless explicitly requested.

## 8. Definition of done

A change is done when:

- [ ] Requirements/acceptance criteria are met.
- [ ] Code follows project structure and conventions (thin router, typed schemas, no secrets).
- [ ] Input validation and error handling are in place (Problem Details for API errors).
- [ ] Auth/permission checks are covered where applicable.
- [ ] Tests added/updated; relevant unit/integration tests pass.
- [ ] Lint/type checks pass (`npm run lint` for frontend; Python lint/type/test checks configured for backend).
- [ ] DB migration included/reviewed if schema changed.
- [ ] Docs updated (`README`, `.env.example`, spec, or API notes) when behavior/setup changes.
- [ ] No secrets/PII committed; secret scan passes.
- [ ] PR description explains what changed, how it was verified, and risks/rollout notes.
