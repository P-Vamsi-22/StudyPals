<<<<<<< HEAD
# Fivefold Study Tracker

A shared GATE study tracker for a five-person study group.

## Run

Backend:

```powershell
python -m pip install fastapi sqlmodel uvicorn python-dotenv
cd backend
uvicorn main:app --reload --port 8000
```

Frontend:

```powershell
cd frontend
npm install
npm run dev
```

Open the Vite URL shown in the terminal.

Google OAuth requires `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from Google Cloud. The current demo login lets the complete interface be exercised without credentials.
=======
# StudyPals
>>>>>>> de71baa26d5b077591cb8c157d19d1dd0092e0f0
