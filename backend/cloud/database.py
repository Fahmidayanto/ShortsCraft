"""Async SQLAlchemy engine + session management for cloud mode."""
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from sqlalchemy.orm import declarative_base

from .config import settings, is_enabled

Base = declarative_base()

_engine = None
_sessionmaker = None


async def init_engine():
    """Create the async engine + sessionmaker and ensure the schema exists.

    Uses ``create_all`` for zero-friction boot (additive-only schema in v1).
    Alembic (see ``alembic/``) is available for controlled migrations later.
    """
    global _engine, _sessionmaker
    if _engine is not None:
        return
    # Import models so their tables register on Base.metadata before create_all.
    from . import models  # noqa: F401

    from sqlalchemy.engine import make_url
    url = make_url(settings.database_url)
    connect_args = {"prepare_threshold": None} if url.drivername == "postgresql+psycopg" else {}
    _engine = create_async_engine(
        url,
        pool_pre_ping=True,
        pool_recycle=300,
        pool_size=10,
        max_overflow=20,
        connect_args=connect_args,
    )
    _sessionmaker = async_sessionmaker(_engine, expire_on_commit=False, class_=AsyncSession)

    async with _engine.begin() as conn:
        # Case-insensitive email uniqueness.
        await conn.execute(text("CREATE EXTENSION IF NOT EXISTS citext"))
        tables = None if is_enabled() else [
            models.User.__table__, models.PasswordCredential.__table__,
            models.BrowserSession.__table__, models.PasswordAttempt.__table__,
            models.MagicLinkToken.__table__, models.SignupAttribution.__table__,
            models.Project.__table__, models.UserVideo.__table__,
            models.UserPreference.__table__, models.UserApiKey.__table__,
            models.Job.__table__, models.Clip.__table__, models.JobLog.__table__,
        ]
        await conn.run_sync(lambda sync_conn: Base.metadata.create_all(sync_conn, tables=tables))


def get_sessionmaker():
    if _sessionmaker is None:
        raise RuntimeError("Cloud DB engine not initialized — call init_engine() first.")
    return _sessionmaker


def session():
    """Return a new AsyncSession context manager (for use outside FastAPI deps)."""
    return get_sessionmaker()()


async def get_db():
    """FastAPI dependency yielding an AsyncSession."""
    async with get_sessionmaker()() as s:
        yield s
