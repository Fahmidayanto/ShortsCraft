"""Explainer Studio API router (/api/explainer/*)."""

import asyncio
import os
import re
import time
import uuid
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from services import explainer_runner as runner

router = APIRouter(prefix="/api/explainer", tags=["ExplainerStudio"])

_JOB_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{8,64}$")

explainer_jobs: Dict[str, Dict[str, Any]] = {}
explainer_semaphore = asyncio.Semaphore(1)
_explainer_tasks: Dict[str, asyncio.Task] = {}


class ScriptRequest(BaseModel):
    topic: str = Field(default="", max_length=400)
    style_id: str = Field(default="vox-halftone", max_length=80)
    aspect: str = "9:16"
    duration_sec: int = 30
    language: str = "id"
    source_url: Optional[str] = None


class GenerateRequest(BaseModel):
    topic: str = Field(default="", max_length=600)
    script_scenes: Optional[List[Dict[str, Any]]] = None
    style_id: str = Field(default="vox-halftone", max_length=80)
    aspect: str = "9:16"
    language: str = "id"
    voice: str = ""
    duration_sec: int = 30
    bgm_enabled: bool = True
    source_url: Optional[str] = None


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
