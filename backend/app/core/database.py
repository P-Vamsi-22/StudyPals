from sqlmodel import create_engine

from app.core.config import settings


database_url = settings.DATABASE_URL
if not database_url:
    raise RuntimeError("DATABASE_URL environment variable is required (Supabase PostgreSQL URI)")

# Supabase URIs starting with postgres:// must be postgresql:// for SQLAlchemy
if database_url.startswith("postgres://"):
    database_url = database_url.replace("postgres://", "postgresql://", 1)

_pool_kwargs = {}
if database_url.startswith("postgresql://"):
    _pool_kwargs = dict(pool_pre_ping=True, pool_recycle=300, pool_size=10, max_overflow=20)

engine = create_engine(database_url, **_pool_kwargs)
