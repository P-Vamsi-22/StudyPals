"""Back up every table of the BuddyPals database to JSON files.

Run it from the backend folder with the venv active:

    python backup_db.py

It reads DATABASE_URL from backend/.env (the same database the app uses), opens a
READ-ONLY connection, and writes one file per table to:

    productivity/backups/<date_time>/<table>.json   (+ a summary.txt with row counts)

It never changes the database. The backups/ folder is git-ignored so your data is
never pushed to GitHub. Keep a copy somewhere safe (e.g. Google Drive).
"""
import datetime
import json
import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine, inspect, text

load_dotenv(dotenv_path=Path(__file__).with_name(".env"))
url = os.getenv("DATABASE_URL")
if not url:
    raise SystemExit("DATABASE_URL is not set (expected in backend/.env)")
if url.startswith("postgres://"):  # same fix the app uses
    url = url.replace("postgres://", "postgresql://", 1)

engine = create_engine(url)
stamp = datetime.datetime.now().strftime("%Y-%m-%d_%H%M%S")
out_dir = Path(__file__).resolve().parent.parent / "backups" / stamp
out_dir.mkdir(parents=True, exist_ok=True)

summary = []
with engine.connect() as connection:
    if engine.dialect.name == "postgresql":
        connection.execute(text("SET TRANSACTION READ ONLY"))  # guarantees nothing is changed
    for table in sorted(inspect(connection).get_table_names()):
        rows = connection.execute(text(f'SELECT * FROM "{table}"')).mappings().all()
        data = [dict(row) for row in rows]
        (out_dir / f"{table}.json").write_text(
            json.dumps(data, default=str, ensure_ascii=False, indent=1), encoding="utf-8"
        )
        summary.append(f"{table}: {len(data)} rows")
        print(summary[-1])

(out_dir / "summary.txt").write_text(
    f"BuddyPals backup taken {stamp}\n" + "\n".join(summary) + "\n", encoding="utf-8"
)
print(f"\nBackup saved to: {out_dir}")
