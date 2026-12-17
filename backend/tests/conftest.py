import importlib
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.pool import StaticPool
from sqlmodel import Session, SQLModel, create_engine


BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

# The current deployment requires a PostgreSQL URL at import time. This value is
# only used if that implementation is imported; all requests use the test engine.
import os
os.environ.setdefault("DATABASE_URL", "sqlite://")

try:
    app_module = importlib.import_module("app.main")
except ModuleNotFoundError as exc:
    if exc.name not in {"app", "app.main"}:
        raise
    app_module = importlib.import_module("main")

app = app_module.app


def _get_user_model():
    if hasattr(app_module, "User"):
        return app_module.User
    try:
        models = importlib.import_module("app.models")
        if hasattr(models, "User"):
            return models.User
    except ModuleNotFoundError:
        pass
    for module_name in ("app.models.user", "app.models.users"):
        try:
            module = importlib.import_module(module_name)
            if hasattr(module, "User"):
                return module.User
        except ModuleNotFoundError:
            continue
    raise ImportError("Could not find the app's User SQLModel")


User = _get_user_model()


@pytest.fixture
def engine(monkeypatch):
    test_engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    SQLModel.metadata.create_all(test_engine)

    # Patch engine everywhere it was imported
    monkeypatch.setattr(app_module, "engine", test_engine, raising=False)
    database_module = sys.modules.get("app.core.database")
    if database_module is None:
        try:
            database_module = importlib.import_module("app.core.database")
        except ModuleNotFoundError:
            database_module = None
    if database_module is not None:
        monkeypatch.setattr(database_module, "engine", test_engine, raising=False)
    for mod_name, mod in list(sys.modules.items()):
        if mod_name.startswith("app.routers.") and mod and hasattr(mod, "engine"):
            monkeypatch.setattr(mod, "engine", test_engine)

    # Startup runs PostgreSQL-only ALTER statements in the legacy app. Tables
    # have already been created from SQLModel metadata above.
    original_startup = app.router.on_startup[:]
    app.router.on_startup.clear()
    try:
        yield test_engine
    finally:
        app.router.on_startup[:] = original_startup
        SQLModel.metadata.drop_all(test_engine)
        test_engine.dispose()


@pytest.fixture
def client(engine):
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def user(engine):
    with Session(engine) as db:
        item = User(name="Test User", email="test@example.com", avatar="T")
        db.add(item)
        db.commit()
        db.refresh(item)
        return item


@pytest.fixture
def second_user(engine):
    with Session(engine) as db:
        item = User(name="Second User", email="second@example.com", avatar="S")
        db.add(item)
        db.commit()
        db.refresh(item)
        return item
