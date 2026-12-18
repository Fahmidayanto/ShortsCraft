import os
from datetime import datetime, timezone
import services.llm_backend as llm_backend
from fastapi import APIRouter
from fastapi.responses import JSONResponse

from core.config import (
    AUTH_ENABLED,
    BILLING_ENABLED,
    DISABLE_YOUTUBE_URL,
    JOB_RETENTION_SECONDS,
)
from core.state import is_stopping

if BILLING_ENABLED or AUTH_ENABLED:
    import cloud
else:
    cloud = None

router = APIRouter(tags=["Health & System"])


@router.get("/health")
async def health():
    """Lightweight liveness probe for basic container orchestration."""
    return {"status": "ok"}


@router.get("/health/deep")
async def health_deep():
    """Deep readiness probe verifying Neon DB and MinIO S3 dependencies."""
    checks = {
        "status": "healthy",
        "database": {"ok": False},
        "storage": {"ok": False},
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    status_code = 200

    # 1. Check Neon PostgreSQL
    if AUTH_ENABLED:
        try:
            from cloud import database
            from sqlalchemy import text
            async with database.session() as s:
                res = await s.execute(text("SELECT 1"))
                if res.scalar() == 1:
                    checks["database"] = {"ok": True, "engine": "neon-postgresql"}
        except Exception as e:
            checks["database"] = {"ok": False, "error": str(e)}
            checks["status"] = "degraded"
            status_code = 503
    else:
        checks["database"] = {"ok": True, "mode": "local_sqlite/none"}

    # 2. Check MinIO S3
    try:
        from services.s3_uploader import ensure_bucket_exists
        s3_ok = ensure_bucket_exists()
        checks["storage"] = {"ok": bool(s3_ok), "driver": "minio-s3"}
        if not s3_ok:
            checks["status"] = "degraded"
            status_code = 503
    except Exception as e:
        checks["storage"] = {"ok": False, "error": str(e)}
        checks["status"] = "degraded"
        status_code = 503

    return JSONResponse(checks, status_code=status_code)


@router.get("/health/ready")
async def health_ready():
    """Readiness probe for Docker HEALTHCHECK."""
    if is_stopping():
        return JSONResponse({"status": "stopping"}, status_code=503)
    return {"status": "ready"}


@router.get("/api/config")
async def get_config():
    """Application capability flags for the frontend."""
    local_llm = None if BILLING_ENABLED else llm_backend.describe()
    server_llm_configured = False if BILLING_ENABLED else bool(
        local_llm
        or any(
            (os.environ.get(var) or "").strip()
            for var in ("GEMINI_API_KEY", "GROQ_API_KEY", "OPENAI_API_KEY")
        )
    )
    return {
        "youtubeUrlEnabled": not DISABLE_YOUTUBE_URL,
        "billingEnabled": BILLING_ENABLED,
        "authEnabled": AUTH_ENABLED,
        "passwordAuthEnabled": bool(AUTH_ENABLED and not BILLING_ENABLED),
        "magicLinkEnabled": bool(AUTH_ENABLED and cloud and hasattr(cloud, "settings") and cloud.settings.smtp_configured),
        "googleAuthEnabled": bool(BILLING_ENABLED and cloud and hasattr(cloud, "settings") and cloud.settings.google_auth_enabled),
        "jobRetentionSeconds": JOB_RETENTION_SECONDS,
        "localLlm": local_llm,
        "serverLlmConfigured": server_llm_configured,
    }
