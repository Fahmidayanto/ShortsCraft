import json
import os
import re
import secrets
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, Header, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator

from core.config import AUTH_ENABLED, OUTPUT_DIR
from hooks import agent_hook

router = APIRouter(prefix="/api/agent-hook", tags=["Agent Hook"])

_JOB_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,128}$")
_KEYFRAME_NAME_RE = re.compile(r"^[A-Za-z0-9._-]{1,128}$")
_KEYFRAME_EXTENSIONS = (".jpg", ".jpeg")
_KEYFRAME_DIRNAME = "keyframes"


def _output_root() -> str:
    return os.path.realpath(os.environ.get("OUTPUT_DIR") or OUTPUT_DIR)


def _verify_hook_token(
    x_agent_hook_token: Optional[str] = Header(default=None, alias="X-Agent-Hook-Token"),
) -> None:
    expected = os.environ.get("AGENT_HOOK_TOKEN", "").strip()
    if expected:
        provided = (x_agent_hook_token or "").strip()
        if not provided or not secrets.compare_digest(provided, expected):
            raise HTTPException(status_code=401, detail="Invalid or missing X-Agent-Hook-Token")
        return
    if AUTH_ENABLED:
        raise HTTPException(
            status_code=403,
            detail="AGENT_HOOK_TOKEN must be configured when AUTH_ENABLED is enabled",
        )


def _resolve_job_dir(job_id: str) -> str:
    if not _JOB_ID_RE.match(job_id) or ".." in job_id:
        raise HTTPException(status_code=400, detail="Invalid job_id format")
    root = _output_root()
    candidate = os.path.realpath(os.path.join(root, job_id))
    try:
        if os.path.commonpath([root, candidate]) != root or candidate == root:
            raise HTTPException(status_code=400, detail="job_id escapes output directory")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid job_id path") from exc
    return candidate


def _get_active_override_source(job_dir: str) -> Optional[str]:
    ov_path = os.path.join(job_dir, "agent_clips_override.json")
    if not os.path.isfile(ov_path):
        return None
    try:
        with open(ov_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        if data and isinstance(data.get("shorts"), list) and len(data["shorts"]) > 0:
            return str(data.get("source") or "unknown")
        return None
    except (OSError, json.JSONDecodeError):
        return None


def _has_active_override(job_dir: str) -> bool:
    return _get_active_override_source(job_dir) is not None


def _resolve_keyframe_path(job_dir: str, filename: str) -> str:
    """Absolute path of a keyframe inside ``<job_dir>/keyframes``.

    Only a bare JPEG basename is accepted: no directory part, no traversal, no
    symlink that leaves the job folder.
    """
    raw = filename or ""
    safe_name = os.path.basename(raw)
    if not safe_name or safe_name != raw or safe_name in (".", ".."):
        raise HTTPException(status_code=400, detail="Invalid keyframe filename")
    if ".." in safe_name or not _KEYFRAME_NAME_RE.match(safe_name):
        raise HTTPException(status_code=400, detail="Invalid keyframe filename")
    if not safe_name.lower().endswith(_KEYFRAME_EXTENSIONS):
        raise HTTPException(status_code=400, detail="Unsupported keyframe extension")

    job_root = os.path.realpath(job_dir)
    keyframe_dir = os.path.realpath(os.path.join(job_root, _KEYFRAME_DIRNAME))
    candidate = os.path.realpath(os.path.join(keyframe_dir, safe_name))
    try:
        if os.path.commonpath([job_root, keyframe_dir]) != job_root or keyframe_dir == job_root:
            raise HTTPException(status_code=400, detail="Keyframe directory escapes the job folder")
        if os.path.commonpath([keyframe_dir, candidate]) != keyframe_dir:
            raise HTTPException(status_code=400, detail="Keyframe path escapes the keyframe directory")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid keyframe path") from exc
    if not os.path.isfile(candidate):
        raise HTTPException(status_code=404, detail=f"Keyframe '{safe_name}' not found")
    return candidate


class ClaimReviewRequest(BaseModel):
    claimed_by: str = Field(default="antigravity", min_length=1, max_length=64)
    ttl_seconds: float = Field(default=300.0, ge=30.0, le=1800.0)


class ClipItem(BaseModel):
    model_config = ConfigDict(extra="allow")

    start: float = Field(..., ge=0.0)
    end: float = Field(..., gt=0.0)
    title: Optional[str] = None
    hook: Optional[str] = None
    viral_hook_text: Optional[str] = None

    @model_validator(mode="after")
    def _check_bounds(self) -> "ClipItem":
        if self.end <= self.start:
            raise ValueError("Clip end must be greater than start")
        return self


class SubmitClipsRequest(BaseModel):
    clips: List[ClipItem] = Field(..., min_length=1, max_length=30)
    source: str = Field(default="local_agent_antigravity", min_length=1, max_length=64)


@router.get("/status", dependencies=[Depends(_verify_hook_token)])
async def hook_status() -> Dict[str, Any]:
    root = _output_root()
    return {
        "ok": True,
        "auth_required": bool(os.environ.get("AGENT_HOOK_TOKEN", "").strip()),
        "output_dir_exists": os.path.isdir(root),
    }


@router.get("/latest", dependencies=[Depends(_verify_hook_token)])
async def get_latest_hook() -> Dict[str, Any]:
    info = agent_hook.get_latest_hook_info(mode="local")
    if not info:
        raise HTTPException(status_code=404, detail="No active transcript hook")

    job_id = str(info.get("job_id") or "").strip()
    job_dir = None
    if job_id and _JOB_ID_RE.match(job_id) and ".." not in job_id:
        try:
            job_dir = _resolve_job_dir(job_id)
        except HTTPException:
            job_dir = None
    if not job_dir or not os.path.isdir(job_dir):
        raw_dir = info.get("output_dir") or ""
        if raw_dir and os.path.isdir(raw_dir):
            job_dir = raw_dir

    claimed = agent_hook.is_agent_review_active(job_dir) if job_dir else False
    override_exists = _has_active_override(job_dir) if job_dir else False

    transcript_data = info.get("transcript_data")
    if transcript_data is None and job_dir:
        tr_path = os.path.join(job_dir, "agent_transcript_ready.json")
        if os.path.isfile(tr_path):
            try:
                with open(tr_path, "r", encoding="utf-8") as f:
                    transcript_data = json.load(f)
            except (OSError, json.JSONDecodeError) as exc:
                raise HTTPException(status_code=503, detail="Transcript file is temporarily unreadable") from exc

    return {
        "job_id": job_id,
        "video_title": info.get("video_title", ""),
        "target_clips": info.get("target_clips", 3),
        "min_seconds": info.get("min_seconds", 60.0),
        "max_seconds": info.get("max_seconds", 90.0),
        "topic_focus": info.get("topic_focus", ""),
        "curation_focus": info.get("curation_focus", ""),
        "language": info.get("language", "id"),
        "detected_language": _detected_language_of(info, transcript_data),
        "timestamp": info.get("timestamp", 0.0),
        "claimed": claimed,
        "override_exists": override_exists,
        "transcript_data": transcript_data,
    }


def _detected_language_of(info: Dict[str, Any], transcript_data: Any) -> str:
    """The real Whisper language, falling back to the configured one."""
    if isinstance(transcript_data, dict):
        detected = transcript_data.get("detected_language")
        if isinstance(detected, str) and detected.strip():
            return detected.strip()
    detected = info.get("detected_language")
    if isinstance(detected, str) and detected.strip():
        return detected.strip()
    return str(info.get("language") or "id")


@router.get("/jobs/{job_id}", dependencies=[Depends(_verify_hook_token)])
async def get_job_hook(job_id: str) -> Dict[str, Any]:
    job_dir = _resolve_job_dir(job_id)
    tr_path = os.path.join(job_dir, "agent_transcript_ready.json")
    if not os.path.isfile(tr_path):
        raise HTTPException(status_code=404, detail=f"Transcript hook not found for job '{job_id}'")
    try:
        with open(tr_path, "r", encoding="utf-8") as f:
            transcript_data = json.load(f)
    except (OSError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=503, detail="Transcript file is temporarily unreadable") from exc

    return {
        "job_id": job_id,
        "claimed": agent_hook.is_agent_review_active(job_dir),
        "override_exists": _has_active_override(job_dir),
        "transcript_data": transcript_data,
    }


@router.get("/keyframe/{job_id}/{filename}", dependencies=[Depends(_verify_hook_token)])
async def get_job_keyframe(job_id: str, filename: str) -> FileResponse:
    """Serve one small speaker keyframe JPEG so a remote watcher can mirror it."""
    job_dir = _resolve_job_dir(job_id)
    path = _resolve_keyframe_path(job_dir, filename)
    return FileResponse(path, media_type="image/jpeg", filename=os.path.basename(path))


@router.post("/claim/{job_id}", dependencies=[Depends(_verify_hook_token)])
async def claim_job_hook(job_id: str, body: Optional[ClaimReviewRequest] = None) -> Dict[str, Any]:
    job_dir = _resolve_job_dir(job_id)
    if not os.path.isdir(job_dir):
        raise HTTPException(status_code=404, detail=f"Job directory not found for '{job_id}'")

    req = body or ClaimReviewRequest()
    existing_source = _get_active_override_source(job_dir)
    already_overridden = existing_source is not None
    if not already_overridden:
        agent_hook.claim_agent_review(
            job_dir,
            claimed_by=req.claimed_by,
            ttl_seconds=req.ttl_seconds,
            mode="local",
        )
    return {
        "ok": True,
        "job_id": job_id,
        "claimed_by": req.claimed_by,
        "ttl_seconds": req.ttl_seconds,
        "already_overridden": already_overridden,
        "override_source": existing_source,
    }


@router.post("/heartbeat/{job_id}", dependencies=[Depends(_verify_hook_token)])
async def heartbeat_job_hook(job_id: str, body: Optional[ClaimReviewRequest] = None) -> Dict[str, Any]:
    """Extend an active agent review lock while Antigravity is still working."""
    job_dir = _resolve_job_dir(job_id)
    if not os.path.isdir(job_dir):
        raise HTTPException(status_code=404, detail=f"Job directory not found for '{job_id}'")

    req = body or ClaimReviewRequest(ttl_seconds=180.0)
    existing_source = _get_active_override_source(job_dir)
    if existing_source is not None:
        return {
            "ok": False,
            "alive": False,
            "job_id": job_id,
            "already_overridden": True,
            "override_source": existing_source,
        }

    agent_hook.claim_agent_review(
        job_dir,
        claimed_by=req.claimed_by,
        ttl_seconds=req.ttl_seconds,
        mode="local",
        quiet=True,
    )
    return {
        "ok": True,
        "alive": True,
        "job_id": job_id,
        "claimed_by": req.claimed_by,
        "ttl_seconds": req.ttl_seconds,
        "already_overridden": False,
    }


@router.post("/release/{job_id}", dependencies=[Depends(_verify_hook_token)])
async def release_job_hook(job_id: str) -> Dict[str, Any]:
    job_dir = _resolve_job_dir(job_id)
    if not os.path.isdir(job_dir):
        raise HTTPException(status_code=404, detail=f"Job directory not found for '{job_id}'")
    released = agent_hook.release_agent_review(job_dir, mode="local")
    return {"ok": True, "job_id": job_id, "released": released}


@router.post("/submit/{job_id}", dependencies=[Depends(_verify_hook_token)])
async def submit_job_hook(job_id: str, body: SubmitClipsRequest) -> Dict[str, Any]:
    job_dir = _resolve_job_dir(job_id)
    if not os.path.isdir(job_dir):
        raise HTTPException(status_code=404, detail=f"Job directory not found for '{job_id}'")

    existing_source = _get_active_override_source(job_dir)
    if (
        existing_source is not None
        and body.source == "local_agent_antigravity"
        and existing_source != "local_agent_antigravity"
    ):
        raise HTTPException(
            status_code=409,
            detail=(
                f"Job '{job_id}' already moved to fallback ({existing_source}); "
                "late override rejected so Phase 1/2 mismatch is never reported as success."
            ),
        )

    raw_clips = [c.model_dump() for c in body.clips]
    agent_hook.submit_agent_clips(job_dir, raw_clips, source=body.source, mode="local")
    return {
        "ok": True,
        "job_id": job_id,
        "count": len(raw_clips),
        "source": body.source,
    }
