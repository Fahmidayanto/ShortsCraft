"""Database persistence service layer for ShortsCraft.

Replaces local storage and in-memory caches by persisting:
1. User UI preferences (user_preferences table)
2. Third-party BYOK API keys (user_api_keys table, encrypted)
3. Pipeline Job execution state (jobs table)
4. Rendered short video clips (clips table)
5. Real-time pipeline console logs (job_logs table)
"""
import base64
import hashlib
from datetime import datetime, timezone
from typing import Optional, Dict, Any, List
from uuid import UUID

from cryptography.fernet import Fernet
from sqlalchemy import select, update, delete, desc, asc
from sqlalchemy.dialects.postgresql import insert

from . import database
from .config import settings
from .models import UserPreference, UserApiKey, Job, Clip, JobLog


# ------------------------------------------------------------------------------
# Cryptography helpers for BYOK storage
# ------------------------------------------------------------------------------

def _get_fernet() -> Fernet:
    secret = settings.jwt_secret or "shortscraft-fallback-secret-key-32b"
    key_bytes = hashlib.sha256(secret.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(key_bytes))


def encrypt_secret(plain_text: str) -> str:
    if not plain_text:
        return ""
    return _get_fernet().encrypt(plain_text.strip().encode("utf-8")).decode("utf-8")


def decrypt_secret(cipher_text: str) -> str:
    if not cipher_text:
        return ""
    try:
        return _get_fernet().decrypt(cipher_text.encode("utf-8")).decode("utf-8")
    except Exception:
        return ""


def mask_key(raw_key: str) -> str:
    if not raw_key or len(raw_key) < 8:
        return "••••••••"
    return f"{raw_key[:4]}••••••••{raw_key[-4:]}"


# ------------------------------------------------------------------------------
# User Preferences
# ------------------------------------------------------------------------------

async def get_user_preferences(user_id: UUID) -> Dict[str, Any]:
    """Retrieve UI preferences for a given user, or return default values."""
    async with database.session() as s:
        stmt = select(UserPreference).where(UserPreference.user_id == user_id)
        result = await s.execute(stmt)
        pref = result.scalar_one_or_none()
        if pref is None:
            return {
                "sidebar_collapsed": False,
                "theme": "dark",
                "hook_prefs": {},
                "watermark_settings": {},
                "editor_settings": {},
                "onboarding_completed": False,
            }
        return {
            "sidebar_collapsed": pref.sidebar_collapsed,
            "theme": pref.theme,
            "hook_prefs": pref.hook_prefs or {},
            "watermark_settings": pref.watermark_settings or {},
            "editor_settings": pref.editor_settings or {},
            "onboarding_completed": pref.onboarding_completed,
            "updated_at": pref.updated_at.isoformat() if pref.updated_at else None,
        }


async def upsert_user_preferences(user_id: UUID, updates: Dict[str, Any]) -> Dict[str, Any]:
    """Insert or update user preferences (UPSERT)."""
    allowed_fields = {
        "sidebar_collapsed", "theme", "hook_prefs",
        "watermark_settings", "editor_settings", "onboarding_completed"
    }
    filtered = {k: v for k, v in updates.items() if k in allowed_fields}

    async with database.session() as s:
        insert_stmt = insert(UserPreference).values(
            user_id=user_id,
            **filtered,
            updated_at=datetime.now(timezone.utc)
        )
        on_conflict_stmt = insert_stmt.on_conflict_do_update(
            index_elements=[UserPreference.user_id],
            set_={**filtered, "updated_at": datetime.now(timezone.utc)}
        )
        await s.execute(on_conflict_stmt)
        await s.commit()

    return await get_user_preferences(user_id)


# ------------------------------------------------------------------------------
# User BYOK Keys
# ------------------------------------------------------------------------------

async def get_user_byok_keys(user_id: UUID) -> List[Dict[str, Any]]:
    """Return all configured BYOK keys for the user with masked values for UI."""
    async with database.session() as s:
        stmt = select(UserApiKey).where(UserApiKey.user_id == user_id)
        result = await s.execute(stmt)
        keys = result.scalars().all()
        output = []
        for k in keys:
            plain = decrypt_secret(k.key_encrypted)
            output.append({
                "id": str(k.id),
                "provider": k.provider,
                "masked_key": mask_key(plain),
                "base_url": k.base_url,
                "model_name": k.model_name,
                "extra_config": k.extra_config or {},
                "created_at": k.created_at.isoformat() if k.created_at else None,
                "updated_at": k.updated_at.isoformat() if k.updated_at else None,
            })
        return output


async def get_user_byok_key_plain(user_id: UUID, provider: str) -> Optional[Dict[str, Any]]:
    """Return plain decrypted BYOK key for worker execution."""
    async with database.session() as s:
        stmt = select(UserApiKey).where(
            UserApiKey.user_id == user_id,
            UserApiKey.provider == provider
        )
        result = await s.execute(stmt)
        record = result.scalar_one_or_none()
        if record is None:
            return None
        return {
            "provider": record.provider,
            "api_key": decrypt_secret(record.key_encrypted),
            "base_url": record.base_url,
            "model_name": record.model_name,
            "extra_config": record.extra_config or {},
        }


async def save_user_byok_key(
    user_id: UUID,
    provider: str,
    api_key: str,
    base_url: Optional[str] = None,
    model_name: Optional[str] = None,
    extra_config: Optional[Dict[str, Any]] = None
) -> None:
    """Save or update an encrypted BYOK key."""
    enc_key = encrypt_secret(api_key)
    async with database.session() as s:
        insert_stmt = insert(UserApiKey).values(
            user_id=user_id,
            provider=provider.strip().lower(),
            key_encrypted=enc_key,
            base_url=base_url.strip().rstrip("/") if base_url else None,
            model_name=model_name.strip() if model_name else None,
            extra_config=extra_config or {},
            updated_at=datetime.now(timezone.utc),
        )
        on_conflict = insert_stmt.on_conflict_do_update(
            constraint="uq_user_provider_key",
            set_={
                "key_encrypted": enc_key,
                "base_url": base_url.strip().rstrip("/") if base_url else None,
                "model_name": model_name.strip() if model_name else None,
                "extra_config": extra_config or {},
                "updated_at": datetime.now(timezone.utc),
            }
        )
        await s.execute(on_conflict)
        await s.commit()


async def delete_user_byok_key(user_id: UUID, provider: str) -> bool:
    """Delete a configured BYOK key."""
    async with database.session() as s:
        stmt = delete(UserApiKey).where(
            UserApiKey.user_id == user_id,
            UserApiKey.provider == provider.strip().lower()
        )
        result = await s.execute(stmt)
        await s.commit()
        return result.rowcount > 0


# ------------------------------------------------------------------------------
# Jobs & Clips Persistence
# ------------------------------------------------------------------------------

async def create_job(
    job_id: str,
    user_id: Optional[UUID] = None,
    source_type: str = "url",
    source_url: Optional[str] = None,
    options: Optional[Dict[str, Any]] = None,
    minio_bucket: str = "shortscraft",
) -> None:
    """Insert a new Job in the queued status."""
    async with database.session() as s:
        job = Job(
            id=job_id,
            user_id=user_id,
            status="queued",
            progress=0,
            source_type=source_type,
            source_url=source_url,
            options=options or {},
            minio_bucket=minio_bucket,
            minio_base_prefix=f"jobs/{job_id}/",
            created_at=datetime.now(timezone.utc),
            updated_at=datetime.now(timezone.utc),
        )
        s.add(job)
        await s.commit()


async def update_job_status(
    job_id: str,
    status: str,
    progress: Optional[int] = None,
    error_message: Optional[str] = None,
    cost_analysis: Optional[Dict[str, Any]] = None,
    minio_base_prefix: Optional[str] = None,
) -> None:
    """Update job lifecycle status and metrics."""
    values: Dict[str, Any] = {
        "status": status,
        "updated_at": datetime.now(timezone.utc),
    }
    if progress is not None:
        values["progress"] = max(0, min(100, int(progress)))
    if error_message is not None:
        values["error_message"] = error_message
    if cost_analysis is not None:
        values["cost_analysis"] = cost_analysis
    if minio_base_prefix is not None:
        values["minio_base_prefix"] = minio_base_prefix
    if status in ("completed", "failed", "cancelled"):
        values["finished_at"] = datetime.now(timezone.utc)

    async with database.session() as s:
        stmt = update(Job).where(Job.id == job_id).values(**values)
        await s.execute(stmt)
        await s.commit()


async def append_job_log(job_id: str, message: str, level: str = "info") -> None:
    """Append a console log line to the job_logs table."""
    async with database.session() as s:
        log_entry = JobLog(
            job_id=job_id,
            level=level,
            message=message,
            created_at=datetime.now(timezone.utc),
        )
        s.add(log_entry)
        await s.commit()


async def get_job_logs(job_id: str, since_id: int = 0) -> List[Dict[str, Any]]:
    """Fetch logs for a job in chronological order."""
    async with database.session() as s:
        stmt = select(JobLog).where(
            JobLog.job_id == job_id,
            JobLog.id > since_id
        ).order_by(asc(JobLog.created_at))
        result = await s.execute(stmt)
        logs = result.scalars().all()
        return [
            {
                "id": log.id,
                "level": log.level,
                "message": log.message,
                "created_at": log.created_at.isoformat() if log.created_at else None,
            }
            for log in logs
        ]


async def save_job_clips(job_id: str, clips: List[Dict[str, Any]]) -> None:
    """Batch insert or replace clips produced by a job."""
    async with database.session() as s:
        # Clear existing clips for this job if updating
        await s.execute(delete(Clip).where(Clip.job_id == job_id))

        for idx, clip in enumerate(clips):
            start = float(clip.get("start", 0.0))
            end = float(clip.get("end", 0.0))
            duration = float(clip.get("duration", round(end - start, 2)))
            db_clip = Clip(
                job_id=job_id,
                clip_index=int(clip.get("index", idx)),
                title=clip.get("title"),
                start_time=start,
                end_time=end,
                duration=duration,
                hook_text=clip.get("hook") or clip.get("hook_text"),
                virality_score=int(clip.get("score") or clip.get("virality_score") or 0),
                media_url=clip.get("video_url") or clip.get("media_url"),
                thumbnail_url=clip.get("thumbnail_url"),
                minio_s3_key=clip.get("minio_s3_key"),
                metadata_payload=clip.get("metadata") or clip,
                created_at=datetime.now(timezone.utc),
                updated_at=datetime.now(timezone.utc),
            )
            s.add(db_clip)
        await s.commit()


async def get_job_record(job_id: str) -> Optional[Dict[str, Any]]:
    """Retrieve full Job details with its clips, formatted for frontend compatibility."""
    async with database.session() as s:
        stmt = select(Job).where(Job.id == job_id)
        res = await s.execute(stmt)
        job = res.scalar_one_or_none()
        if job is None:
            return None

        # Fetch clips
        clips_stmt = select(Clip).where(Clip.job_id == job_id).order_by(asc(Clip.clip_index))
        clips_res = await s.execute(clips_stmt)
        clips = clips_res.scalars().all()

        clips_formatted = []
        for c in clips:
            clips_formatted.append({
                "id": str(c.id),
                "index": c.clip_index,
                "title": c.title,
                "start": float(c.start_time),
                "end": float(c.end_time),
                "duration": float(c.duration),
                "hook": c.hook_text,
                "score": c.virality_score,
                "video_url": c.media_url,
                "thumbnail_url": c.thumbnail_url,
                "minio_s3_key": c.minio_s3_key,
                "metadata": c.metadata_payload or {},
            })

        # Fetch recent logs (last 50)
        logs_stmt = select(JobLog.message).where(JobLog.job_id == job_id).order_by(desc(JobLog.created_at)).limit(50)
        logs_res = await s.execute(logs_stmt)
        logs_list = list(reversed([row[0] for row in logs_res.fetchall()]))

        return {
            "job_id": job.id,
            "status": job.status,
            "progress": job.progress,
            "source_type": job.source_type,
            "source_url": job.source_url,
            "options": job.options or {},
            "created_at": job.created_at.isoformat() if job.created_at else None,
            "finished_at": job.finished_at.isoformat() if job.finished_at else None,
            "error": job.error_message,
            "logs": logs_list,
            "result": {
                "clips": clips_formatted,
                "cost_analysis": job.cost_analysis or {},
            } if job.status == "completed" or clips_formatted else None,
        }


async def list_user_jobs(user_id: UUID, limit: int = 30) -> List[Dict[str, Any]]:
    """List recent completed or processing jobs for a user."""
    async with database.session() as s:
        stmt = select(Job).where(Job.user_id == user_id).order_by(desc(Job.created_at)).limit(limit)
        result = await s.execute(stmt)
        jobs = result.scalars().all()
        return [
            {
                "job_id": j.id,
                "status": j.status,
                "progress": j.progress,
                "source_type": j.source_type,
                "source_url": j.source_url,
                "created_at": j.created_at.isoformat() if j.created_at else None,
            }
            for j in jobs
        ]

