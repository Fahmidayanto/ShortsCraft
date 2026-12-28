"""Explainer Studio API router (/api/explainer/*)."""

import asyncio
import os
import re
import time
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field

from routers.agent_hook import _verify_hook_token
from services import explainer_runner as runner

router = APIRouter(prefix="/api/explainer", tags=["ExplainerStudio"])

_JOB_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{8,64}$")

explainer_jobs: Dict[str, Dict[str, Any]] = {}
explainer_semaphore = asyncio.Semaphore(1)
_explainer_tasks: Dict[str, asyncio.Task] = {}


class ScriptRequest(BaseModel):
    topic: str = Field(default="", max_length=4000)
    style_id: str = Field(default="vox-halftone", max_length=80)
    aspect: str = "9:16"
    duration_sec: int = 30
    language: str = "id"
    source_url: Optional[str] = None


class GenerateRequest(BaseModel):
    topic: str = Field(default="", max_length=4000)
    script_scenes: Optional[List[Dict[str, Any]]] = None
    style_id: str = Field(default="vox-halftone", max_length=80)
    aspect: str = "9:16"
    language: str = "id"
    voice: str = ""
    duration_sec: int = 30
    bgm_enabled: bool = True
    source_url: Optional[str] = None


class ExplainerClaimRequest(BaseModel):
    claimed_by: str = Field(default="antigravity", min_length=1, max_length=64)
    ttl_seconds: float = Field(default=300.0, ge=30.0, le=900.0)


class ExplainScene(BaseModel):
    model_config = ConfigDict(extra="allow")

    heading: Optional[str] = None
    text: Optional[str] = None
    voiceover: Optional[str] = None


class SubmitExplainerRequest(BaseModel):
    title: Optional[str] = Field(default=None, max_length=200)
    scenes: List[ExplainScene] = Field(default_factory=list, max_length=8)
    custom_scene_html: Optional[str] = None
    source: str = Field(default="local_agent_antigravity", min_length=1, max_length=64)


def _explainer_job_dir(job_id: str) -> str:
    if not _JOB_ID_RE.match(job_id or ""):
        raise HTTPException(status_code=400, detail="Invalid job_id")
    root = runner._explainer_output_root()
    candidate = os.path.realpath(os.path.join(root, f"explainer_{job_id}"))
    try:
        if os.path.commonpath([root, candidate]) != root or candidate == root:
            raise HTTPException(status_code=400, detail="job_id escapes output directory")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid job_id path") from exc
    return candidate


def _validate_style(style_id: str) -> Dict[str, Any]:
    style = runner.get_style(style_id)
    if not style:
        raise HTTPException(status_code=400, detail="Unknown style_id")
    return style


@router.get("/health")
async def explainer_health():
    return runner.engine_health()


@router.get("/styles")
async def explainer_styles(
    category: str = Query(default=""),
    q: str = Query(default=""),
    engine: str = Query(default=""),
):
    return runner.list_styles(category=category, q=q, engine=engine)


@router.post("/script")
async def explainer_script(req: ScriptRequest):
    if not req.topic.strip():
        raise HTTPException(status_code=400, detail="Topic is required")
    _validate_style(req.style_id)
    aspect = req.aspect if req.aspect in ("9:16", "16:9") else "9:16"
    language = req.language if req.language in ("id", "en") else "id"
    result = await asyncio.to_thread(
        runner.generate_script,
        req.topic.strip(),
        req.style_id,
        aspect,
        req.duration_sec,
        language,
        req.source_url or "",
    )
    return result


@router.post("/generate")
async def explainer_generate(req: GenerateRequest):
    if not req.topic.strip() and not req.script_scenes:
        raise HTTPException(status_code=400, detail="Topic or script_scenes is required")
    _validate_style(req.style_id)
    job_id = uuid.uuid4().hex[:12]
    aspect = req.aspect if req.aspect in ("9:16", "16:9") else "9:16"
    language = req.language if req.language in ("id", "en") else "id"
    duration = max(15, min(180, int(req.duration_sec or 30)))
    params = {
        "topic": req.topic.strip() or "Explainer",
        "script_scenes": req.script_scenes,
        "style_id": req.style_id,
        "aspect": aspect,
        "language": language,
        "voice": req.voice,
        "duration_sec": duration,
        "bgm_enabled": bool(req.bgm_enabled),
        "source_url": req.source_url or "",
    }
    state: Dict[str, Any] = {
        "job_id": job_id,
        "status": "queued",
        "phase": "script",
        "phase_label": "1. Script",
        "progress": 0,
        "logs": [],
        "video_url": None,
        "error": None,
        "title": params["topic"],
        "scenes": [],
        "style_id": req.style_id,
        "aspect": aspect,
        "language": language,
        "duration_sec": duration,
        "created_at": time.time(),
    }
    explainer_jobs[job_id] = state

    async def _worker():
        async with explainer_semaphore:
            current = explainer_jobs.get(job_id)
            if not current or current.get("status") == "cancelled":
                return
            await runner.run_explainer_job(job_id, params, current)

    _explainer_tasks[job_id] = asyncio.create_task(_worker())
    return {"job_id": job_id, "status": "queued"}


@router.get("/status/{job_id}")
async def explainer_status(job_id: str):
    if not _JOB_ID_RE.match(job_id or ""):
        raise HTTPException(status_code=400, detail="Invalid job_id")
    job = explainer_jobs.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return {
        "job_id": job_id,
        "status": job.get("status"),
        "phase": job.get("phase"),
        "phase_label": job.get("phase_label"),
        "progress": job.get("progress", 0),
        "logs": job.get("logs", [])[-120:],
        "video_url": job.get("video_url"),
        "error": job.get("error"),
        "title": job.get("title"),
        "scenes": job.get("scenes", []),
    }


@router.post("/cancel/{job_id}")
async def explainer_cancel(job_id: str):
    if not _JOB_ID_RE.match(job_id or ""):
        raise HTTPException(status_code=400, detail="Invalid job_id")
    job = explainer_jobs.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    runner.request_cancel(job_id)
    task = _explainer_tasks.get(job_id)
    if task and not task.done():
        job["status"] = "cancelled"
        job["error"] = "Cancelled by user"
        task.cancel()
    elif job.get("status") in ("queued", "running"):
        job["status"] = "cancelled"
        job["error"] = "Cancelled by user"
    return {"job_id": job_id, "status": job.get("status")}


@router.get("/agent-hook/latest", dependencies=[Depends(_verify_hook_token)])
async def explainer_agent_hook_latest():
    runner.touch_explainer_watcher_heartbeat()
    data = runner.read_latest_explainer_hook()
    if not data:
        raise HTTPException(status_code=404, detail="No explainer hook waiting")
    job_id = str(data.get("job_id") or "")
    if _JOB_ID_RE.match(job_id):
        job_dir = _explainer_job_dir(job_id)
        data["claimed"] = runner.is_explainer_review_active(job_dir)
        data["override_exists"] = runner._has_explainer_override(job_dir)
    return data


@router.post("/agent-hook/claim/{job_id}", dependencies=[Depends(_verify_hook_token)])
async def explainer_agent_hook_claim(job_id: str, body: Optional[ExplainerClaimRequest] = None):
    job_dir = _explainer_job_dir(job_id)
    req = body or ExplainerClaimRequest()
    runner.touch_explainer_watcher_heartbeat(claimed_by=req.claimed_by)
    already_overridden = runner._has_explainer_override(job_dir)
    if not already_overridden:
        os.makedirs(job_dir, exist_ok=True)
        runner.claim_explainer_review(job_dir, claimed_by=req.claimed_by, ttl_seconds=req.ttl_seconds)
    return {
        "ok": True,
        "job_id": job_id,
        "claimed_by": req.claimed_by,
        "ttl_seconds": req.ttl_seconds,
        "already_overridden": already_overridden,
    }


@router.post("/agent-hook/release/{job_id}", dependencies=[Depends(_verify_hook_token)])
async def explainer_agent_hook_release(job_id: str):
    job_dir = _explainer_job_dir(job_id)
    released = runner.release_explainer_review(job_dir)
    return {"ok": True, "job_id": job_id, "released": released}


@router.post("/agent-hook/submit/{job_id}", dependencies=[Depends(_verify_hook_token)])
async def explainer_agent_hook_submit(job_id: str, body: SubmitExplainerRequest):
    job_dir = _explainer_job_dir(job_id)
    if not os.path.isdir(job_dir):
        raise HTTPException(status_code=404, detail="Explainer job directory not found")

    scenes = [s.model_dump() for s in body.scenes]
    cleaned = runner._clean_override_scenes(scenes)
    if not cleaned:
        raise HTTPException(status_code=400, detail="At least one valid scene is required")

    custom_html = body.custom_scene_html
    has_custom_html = False
    uses_runtime = False
    if custom_html:
        size = len(custom_html.encode("utf-8"))
        if size > 256 * 1024:
            print(f"⚠️ [EXPLAINER HOOK] custom_scene_html too large ({size} bytes); ignoring", flush=True)
            custom_html = None
        elif "window.seekTo" not in custom_html or "window.READY" not in custom_html:
            print("⚠️ [EXPLAINER HOOK] custom_scene_html missing window.seekTo/window.READY; ignoring", flush=True)
            custom_html = None
        else:
            has_custom_html = True
            uses_runtime = bool(
                "ExplainerStage" in custom_html
                or re.search(r"\bthree\b|three\.module", custom_html, re.IGNORECASE)
            )
            uses_physical_3d = bool(
                "createPhysicalWorld" in custom_html
                or "PCFSoftShadowMap" in custom_html
                or "loadGLB" in custom_html
            )
            print(
                f"[EXPLAINER HOOK] custom_scene_html uses_runtime={str(uses_runtime).lower()} "
                f"uses_physical_3d={str(uses_physical_3d).lower()}",
                flush=True,
            )

    runner.save_explainer_override(
        job_dir,
        title=body.title or "",
        scenes=cleaned,
        custom_scene_html=custom_html,
        source=body.source,
    )
    resp = {
        "ok": True,
        "job_id": job_id,
        "scene_count": len(cleaned),
        "has_custom_html": has_custom_html,
        "uses_runtime": uses_runtime,
    }
    if has_custom_html and not uses_runtime:
        resp["runtime_warning"] = (
            "custom_scene_html does not use type='module' + three + /core/runtime/stage.js "
            "(createPhysicalWorld / PCFSoftShadowMap / loadGLB)."
        )
    return resp
