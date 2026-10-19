"""Async SQLAlchemy engine + session management for cloud mode."""
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from .config import settings, is_enabled
from .models import Base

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
    from .models import (
        User, PasswordCredential, BrowserSession, PasswordAttempt,
        MagicLinkToken, SignupAttribution, Project, UserVideo,
        UserPreference, UserApiKey, Job, Clip, JobLog,
    )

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
            User.__table__, PasswordCredential.__table__,
            BrowserSession.__table__, PasswordAttempt.__table__,
            MagicLinkToken.__table__, SignupAttribution.__table__,
            Project.__table__, UserVideo.__table__,
            UserPreference.__table__, UserApiKey.__table__,
            Job.__table__, Clip.__table__, JobLog.__table__,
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
