# AGENTS.md

## Project

StudyPals is a shared GATE study tracker for a five-person study group. It supports focus/pomodoro sessions, study logging, goals, task/checklist management, calendar planning, syllabus tracking, group chat, daily reports, and XP/streak gamification.

## Stack

- **Backend:** Python 3.12, FastAPI, Pydantic v2, SQLModel, Uvicorn
- **Database:** PostgreSQL (Supabase) via `psycopg`
- **Auth:** Google OAuth (ID token verification)
- **Frontend:** React 19, Vite, Recharts, Lucide React
- **Deployment:** Render (backend + frontend)

## Repository layout

```text
.
├── AGENTS.md
├── README.md
├── .env.example
├── backend/
│   ├── .env.example
│   ├── requirements.txt
│   ├── main.py                 # Current FastAPI app, models, schemas, routes
│   └── app/                    # Target modular layout
│       ├── core/               # config/settings, db, security, shared utilities
│       ├── models/             # SQLModel table models
│       ├── schemas/            # Pydantic request/response schemas
│       ├── routers/            # API route modules (thin controllers)
│       └── services/           # business logic and data operations
├── frontend/
│   ├── .env.example
│   ├── package.json
│   ├── vite.config.js
│   └── src/
│       ├── App.jsx             # main app shell/state
│       ├── focusTimer.js       # timer state/helpers
│       ├── groupChat.js        # chat data/polling
│       ├── syllabusData.js     # syllabus content
│       └── *.jsx/css           # UI components and styles
├── docs/                       # engineering standards and logs
└── specs/                      # feature specs
```

> Note: The backend is currently implemented in `backend/main.py`. New backend work should move toward the `backend/app/` modular structure (routers/services/models/schemas/core) without changing behavior.

## Commands

### Backend

From the project root:

```powershell
python -m pip install -r backend/requirements.txt
cd backend
uvicorn main:app --reload --port 8000
```

### Frontend

```powershell
cd frontend
npm install
npm run dev      # local dev server
npm run build    # production build
npm run lint     # oxlint
```

## Conventions

- **Python:** Use Python 3.12+ with type hints on function signatures, request/response models, and non-trivial locals where helpful.
- **API shape:** Keep routers thin; put business logic in services. Validate inputs with Pydantic/SQLModel schemas.
- **Responses:** Use explicit `response_model` (or typed responses) for API endpoints. Return consistent JSON shapes.
- **Errors:** Use RFC 9457 Problem Details-style error responses (`type`, `title`, `status`, `detail`, `instance`) for API errors.
- **Config:** Use environment variables via `pydantic-settings` (or a central settings module) instead of scattered `os.getenv` calls.
- **Database:** Use SQLModel/SQLAlchemy sessions; keep transactions explicit and avoid N+1/query-heavy patterns.
- **Frontend:** Keep API calls in a small client layer, separate from presentational components. Handle loading, error, and empty states.
- **Security:** Never commit secrets. Keep credentials in `.env` files (gitignored) and document required keys in `.env.example`.
- **Changes:** Prefer small, focused commits and PRs. Add or update tests for behavior changes.
