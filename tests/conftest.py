
import os

from dotenv import load_dotenv
import pytest
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session, sessionmaker

load_dotenv()

# Ensure app.core.config.settings, app.db.session.engine, and SessionLocal
# bind exclusively to TEST_DATABASE_URL (never to primary DATABASE_URL) when
# running pytest directly from the CLI.
_configured_test_url = os.getenv("TEST_DATABASE_URL")
if _configured_test_url:
    try:
        _parsed_test_url = make_url(_configured_test_url)
    except Exception:
        _parsed_test_url = None
    if (
        _parsed_test_url is not None
        and "test" in (_parsed_test_url.database or "").lower()
    ):
        os.environ["DATABASE_URL"] = _configured_test_url

from app.db.base import Base

# Import models so all tables are registered with Base.metadata.
from app.db import models as core_models  # noqa: F401
from app.db import laboratory_models as lab_models  # noqa: F401
from app.db import session as db_session_module


@pytest.fixture(scope="session")
def test_engine():
    database_url = os.getenv("TEST_DATABASE_URL")

    if not database_url:
        pytest.fail(
            "TEST_DATABASE_URL is required. "
            "Set it to a dedicated PostgreSQL test database."
        )

    url = make_url(database_url)
    database_name = (url.database or "").lower()

    if "test" not in database_name:
        pytest.fail(
            "Refusing to run tests: the database name must contain 'test'."
        )

    engine = create_engine(database_url, pool_pre_ping=True)

    try:
        # Alembic manages the schema. Tests must never drop or recreate it.
        from sqlalchemy import inspect

        inspector = inspect(engine)
        required_tables = {
            "users",
            "patients",
            "visits",
            "invoices",
            "invoice_items",
            "payments",
        }
        existing_tables = set(inspector.get_table_names())
        missing_tables = required_tables - existing_tables

        if missing_tables:
            pytest.fail(
                "Test database schema is incomplete. "
                f"Missing tables: {sorted(missing_tables)}. "
                "Run Alembic migrations against the dedicated test database."
            )

        yield engine
    finally:
        db_session_module.engine.dispose()
        engine.dispose()


@pytest.fixture
def db(test_engine, monkeypatch):
    connection = test_engine.connect()
    transaction = connection.begin()
    session = Session(
        bind=connection,
        autoflush=False,
        expire_on_commit=False,
        join_transaction_mode="create_savepoint",
    )
    monkeypatch.setattr(
        db_session_module,
        "SessionLocal",
        sessionmaker(
            bind=connection,
            autoflush=False,
            autocommit=False,
            expire_on_commit=False,
            join_transaction_mode="create_savepoint",
        ),
    )

    try:
        # Keep migration-seeded default categories intact in hospital_pytest while
        # giving each unit test an isolated baseline inside its rolled-back savepoint.
        from sqlalchemy import text

        session.execute(
            text(
                "DELETE FROM medicine_categories "
                "WHERE NOT EXISTS ("
                "  SELECT 1 FROM medicines WHERE medicines.category_id = medicine_categories.id"
                ")"
            )
        )
        yield session
    finally:
        session.close()
        if transaction.is_active:
            transaction.rollback()
        connection.close()


from fastapi.testclient import TestClient

from app.db.session import get_db
from app.main import app


@pytest.fixture
def client(db):
    def override_get_db():
        yield db

    app.dependency_overrides[get_db] = override_get_db

    try:
        with TestClient(app) as test_client:
            yield test_client
    finally:
        app.dependency_overrides.pop(get_db, None)