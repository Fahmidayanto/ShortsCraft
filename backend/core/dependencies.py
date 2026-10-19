import os
from typing import Optional, Any, Dict, Callable, Awaitable
from fastapi import Request, HTTPException, Depends

from core.config import BILLING_ENABLED, AUTH_ENABLED
from core.security import is_masked_key

# Optional cloud module loading
if BILLING_ENABLED:
    import cloud
    from cloud import managed_keys
    from cloud.auth import get_current_user_optional
else:
    cloud = None
    managed_keys = None

    async def get_current_user_optional(request: Request):
        return None

if AUTH_ENABLED and not BILLING_ENABLED:
    import cloud


async def _user_from_request(request: Request):
    """Load the authenticated cloud user (or None). Cheap indexed lookup."""
    return await get_current_user_optional(request)


async def _owner_id(request: Request) -> Optional[str]:
    """The authenticated cloud user's id to stamp on a new job/session, or None
    for self-host / BYOK / anonymous (BILLING off -> nothing to scope)."""
    if not BILLING_ENABLED:
        return None
    user = await _user_from_request(request)
    return str(user.id) if user else None


async def _assert_job_owner(request: Request, record: Any) -> None:
    """Cloud multi-tenant guard: reject unless the caller owns this in-memory
    job/session record.

    No-op for self-host (BILLING off) and for records with no owner stamped
    (BYOK / self-host jobs never set user_id). Returns 404 rather than 403 so
    a non-owner can't even confirm the id exists.
    """
    if not BILLING_ENABLED:
        return
    owner = record.get("user_id") if isinstance(record, dict) else None
    if owner is None:
        return
    user = await _user_from_request(request)
    if user is None or str(user.id) != str(owner):
        raise HTTPException(status_code=404, detail="Not found")


class JobOwnerGuard:
    """FastAPI native Dependency Injection guard for multi-tenant job/session ownership."""

    def __init__(self, request: Request):
        self.request = request

    async def __call__(self, record: Any) -> Any:
        await _assert_job_owner(self.request, record)
        return record

    async def require_restored_job(self, job_id: str) -> Dict[str, Any]:
        from core.state import jobs
        await _ensure_job_files(job_id, self.request)
        if job_id not in jobs:
            raise HTTPException(status_code=404, detail="Job not found")
        job = jobs[job_id]
        await _assert_job_owner(self.request, job)
        return job

    async def require_session(self, session_id: str) -> Dict[str, Any]:
        from core.state import thumbnail_sessions
        session = thumbnail_sessions.get(session_id)
        if not session:
            raise HTTPException(status_code=404, detail="Session not found")
        await _assert_job_owner(self.request, session)
        return session


async def get_current_job_owner(request: Request) -> JobOwnerGuard:
    """FastAPI Depends provider returning a request-bound JobOwnerGuard."""
    return JobOwnerGuard(request)


async def get_owned_restored_job(job_id: str, request: Request) -> Dict[str, Any]:
    """FastAPI Depends provider for path-parameter `{job_id}` routes that auto-restore from R2."""
    return await JobOwnerGuard(request).require_restored_job(job_id)


async def get_owned_thumbnail_session(session_id: str, request: Request) -> Dict[str, Any]:
    """FastAPI Depends provider for `{session_id}` thumbnail routes."""
    return await JobOwnerGuard(request).require_session(session_id)


def _resolve_guard(request: Request, guard: Any) -> JobOwnerGuard:
    """Ensure direct Python function calls in unit tests (where Depends default isn't resolved by FastAPI) work seamlessly."""
    if isinstance(guard, JobOwnerGuard):
        return guard
    return JobOwnerGuard(request)



async def resolve_gemini(request: Request) -> Optional[str]:
    """Resolve the Gemini API key for a request.

    Cloud (hosted) is PAID-ONLY: there is no BYOK for the core pipeline, so the
    X-Gemini-Key header is ignored. An entitled user gets the managed server key.
    Self-host keeps BYOK: header wins (if not masked), else DB fallback, else env.
    """
    if BILLING_ENABLED:
        user = await _user_from_request(request)
        if managed_keys and managed_keys.has_active_entitlement(user):
            return managed_keys.gemini_key()
        return None
    header = request.headers.get("X-Gemini-Key")
    if header and not is_masked_key(header):
        return header
    if AUTH_ENABLED:
        try:
            from cloud import persistence
            from cloud.user_routes import require_auth
            user = await require_auth(request)
            if user:
                key_rec = await persistence.get_user_byok_key_plain(user.id, "gemini")
                if key_rec and key_rec.get("api_key"):
                    return key_rec["api_key"]
        except Exception:
            pass
    return os.environ.get("GEMINI_API_KEY")


def gemini_missing_error():
    """The right 4xx when no Gemini key could be resolved."""
    if BILLING_ENABLED:
        return HTTPException(status_code=402, detail={
            "error": "no_plan",
            "message": "This action needs an active plan. Choose a plan or add your own API key.",
        })
    return HTTPException(status_code=400, detail="Missing X-Gemini-Key header")


async def require_managed_entitlement(request: Request):
    """Gate a managed compute endpoint that doesn't resolve a Gemini key itself."""
    if not BILLING_ENABLED:
        return None
    user = await _user_from_request(request)
    if not (managed_keys and managed_keys.has_active_entitlement(user)):
        raise gemini_missing_error()
    return user


async def reserve_managed_action(request: Request, minutes: int, job_id: str, job_type: str):
    """Meter a secondary managed operation (hook burn, dubbing, etc.)."""
    if not BILLING_ENABLED or minutes <= 0:
        return None
    user = await _user_from_request(request)
    if not (managed_keys and managed_keys.has_active_entitlement(user)):
        return None
    try:
        from cloud import metering as _metering
        return await _metering.reserve_minutes(user.id, minutes, job_id, job_type)
    except Exception as e:
        if hasattr(e, "required") and hasattr(e, "remaining"):
            raise HTTPException(status_code=402, detail={
                "error": "quota_exceeded",
                "minutes_required": getattr(e, "required", 1),
                "minutes_remaining": getattr(e, "remaining", 0),
            })
        raise


def _strip_burned_captions(output_dir: str, filename: str) -> str:
    """Walk subtitled_<ts>_ prefixes back to clean clip."""
    import re
    while True:
        m = re.match(r"^subtitled_\d+_(.+)$", filename)
        if not m or not os.path.exists(os.path.join(output_dir, m.group(1))):
            return filename
        filename = m.group(1)


def _archive_clip_edit_bg(job_id: str, clip_index: int, filename: str):
    """Fire-and-forget R2 re-archive of an edited clip (managed jobs only)."""
    if not BILLING_ENABLED:
        return
    import asyncio
    from core.config import OUTPUT_DIR
    from core.state import jobs
    job = jobs.get(job_id) or {}
    user_id = job.get("user_id")
    if not user_id:
        return
    output_dir = os.path.join(OUTPUT_DIR, job_id)

    async def _run():
        try:
            from cloud import videos
            await videos.archive_clip_edit(user_id, job_id, clip_index, output_dir, filename)
        except Exception as e:
            print(f"⚠️ Background archive of edit failed for {job_id} clip {clip_index}: {e}")

    asyncio.create_task(_run())


async def _ensure_job_files(job_id: str, request: Request) -> bool:
    """Make a completed job usable again after its working files vanished."""
    import glob
    from core.config import OUTPUT_DIR
    from core.state import jobs
    job_dir = os.path.join(OUTPUT_DIR, job_id)
    if job_id in jobs and glob.glob(os.path.join(job_dir, "*_metadata.json")):
        return True
    if not BILLING_ENABLED:
        return False
    try:
        import app
        if hasattr(app, "restore_project"):
            await app.restore_project(job_id, request)
            return True
        return False
    except HTTPException:
        return False
    except Exception as e:
        print(f"⚠️ Auto-restore failed for {job_id}: {e}")
        return False

