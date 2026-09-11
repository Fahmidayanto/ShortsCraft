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
    from . import auth, password_auth, user_routes
    from fastapi import HTTPException
    from fastapi.exceptions import RequestValidationError
    from fastapi.exception_handlers import request_validation_exception_handler
    from fastapi.responses import JSONResponse
    validate_required()
    app.include_router(auth.router)
    app.include_router(password_auth.router)
    app.include_router(user_routes.router)

    @app.exception_handler(RequestValidationError)
    async def safe_auth_validation(request, error):
        if request.url.path.startswith("/api/auth/"):
            # Pydantic includes the rejected input by default, including passwords.
            return JSONResponse({"detail": "Please check your name, email, and password."}, status_code=422)
        return await request_validation_exception_handler(request, error)

    @app.middleware("http")
    async def protect_browser_session(request, call_next):
        if request.method not in ("GET", "HEAD", "OPTIONS") and request.cookies.get(password_auth.COOKIE):
            try:
                password_auth.validate_origin(request)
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

    from . import auth, oauth, billing, social_profiles, videos, api_keys, account, mcp_oauth, user_routes
    oauth.register()
    billing._init_stripe()
    app.include_router(auth.router)
    app.include_router(oauth.router)
    app.include_router(billing.router)
    app.include_router(social_profiles.router)
    app.include_router(videos.router)
    app.include_router(api_keys.router)
    app.include_router(mcp_oauth.router)
    app.include_router(account.router)
    app.include_router(user_routes.router)


async def setup_async(app, keep_reservation_ids=None):
    """Async initialization done inside the FastAPI lifespan.

    DB engine, orphaned-reservation cleanup and the metering sweeper live here.
    ``keep_reservation_ids`` belong to jobs being resumed after a restart and
    must not be refunded (see app._resume_interrupted_jobs).
    """
    from . import database, digest, metering, videos
    await database.init_engine()
    await metering.release_orphaned_reservations(keep_ids=keep_reservation_ids)
    metering.start_sweeper()
    videos.start_sweeper()
    digest.start_digest()
    print("☁️  Cloud billing mode ENABLED (DB ready, metering active).")
