"""Optional cloud (paid / managed-keys) mode for ShortsCraft.

This whole package is dormant unless the ``BILLING_ENABLED`` env flag is set.
``app.py`` imports it only in that case, so self-hosters never need the extra
dependencies in ``requirements-billing.txt``.

Wiring is split in two because Starlette forbids adding middleware after the app
has started:
  - ``setup_sync(app)``   -> runs at import time (middleware + routers)
  - ``setup_async(app)``  -> runs in the lifespan (DB engine, sweeper, orphans)

Both are built up phase by phase; each phase appends its own wiring.
"""
from .config import is_enabled, settings, validate_required  # noqa: F401


def setup_auth(app):
    """Account access for BYOK installations without activating paid services."""
    from .auth import router as auth_router
    from .password_auth import router as password_auth_router, COOKIE as SESSION_COOKIE, validate_origin
    from .user_routes import router as user_routes_router
    from fastapi import HTTPException
    from fastapi.exceptions import RequestValidationError
    from fastapi.exception_handlers import request_validation_exception_handler
    from fastapi.responses import JSONResponse
    validate_required()
    app.include_router(auth_router)
    app.include_router(password_auth_router)
    app.include_router(user_routes_router)

    @app.exception_handler(RequestValidationError)
    async def safe_auth_validation(request, error):
        if request.url.path.startswith("/api/auth/"):
            # Pydantic includes the rejected input by default, including passwords.
            return JSONResponse({"detail": "Please check your name, email, and password."}, status_code=422)
        return await request_validation_exception_handler(request, error)

    @app.middleware("http")
    async def protect_browser_session(request, call_next):
        if request.method not in ("GET", "HEAD", "OPTIONS") and request.cookies.get(SESSION_COOKIE):
            try:
                validate_origin(request)
            except HTTPException:
                return JSONResponse({"detail": "Request origin is not allowed."}, status_code=403)
        response = await call_next(request)
        if request.url.path.startswith("/api/auth/") or request.url.path == "/api/me":
            response.headers["Cache-Control"] = "no-store"
        return response


def setup_sync(app):
    """Synchronous wiring done at import time (before the app serves).

    Middleware and routers must be attached here. Fails fast on missing config
    so a misconfigured deploy never boots half-enabled.
    """
    validate_required()

    # SessionMiddleware backs the OAuth state handshake.
    from starlette.middleware.sessions import SessionMiddleware
    app.add_middleware(SessionMiddleware, secret_key=settings.jwt_secret)

    from .auth import router as auth_router
    from .oauth import router as oauth_router, register as oauth_register
    from .billing import router as billing_router, _init_stripe
    from .social_profiles import router as social_profiles_router
    from .videos import router as videos_router
    from .api_keys import router as api_keys_router
    from .account import router as account_router
    from .mcp_oauth import router as mcp_oauth_router
    from .user_routes import router as user_routes_router
    oauth_register()
    _init_stripe()
    app.include_router(auth_router)
    app.include_router(oauth_router)
    app.include_router(billing_router)
    app.include_router(social_profiles_router)
    app.include_router(videos_router)
    app.include_router(api_keys_router)
    app.include_router(mcp_oauth_router)
    app.include_router(account_router)
    app.include_router(user_routes_router)


async def setup_async(app, keep_reservation_ids=None):
    """Async initialization done inside the FastAPI lifespan.

    DB engine, orphaned-reservation cleanup and the metering sweeper live here.
    ``keep_reservation_ids`` belong to jobs being resumed after a restart and
    must not be refunded (see app._resume_interrupted_jobs).
    """
    from .database import init_engine
    from .digest import start_digest
    from .metering import release_orphaned_reservations, start_sweeper as start_metering_sweeper
    from .videos import start_sweeper as start_videos_sweeper
    await init_engine()
    await release_orphaned_reservations(keep_ids=keep_reservation_ids)
    start_metering_sweeper()
    start_videos_sweeper()
    start_digest()
    print("☁️  Cloud billing mode ENABLED (DB ready, metering active).")
