import asyncio
import importlib.util
import sys
import types
from pathlib import Path

import httpx
from fastapi import FastAPI

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

if importlib.util.find_spec("boto3") is None and "services.s3_uploader" not in sys.modules:
    _s3_stub = types.ModuleType("services.s3_uploader")
    _s3_stub.upload_job_artifacts = lambda *_a, **_kw: {}
    sys.modules["services.s3_uploader"] = _s3_stub

from core.state import jobs as state_jobs
from routers.jobs import router as jobs_router


def _get(app: FastAPI, path: str) -> httpx.Response:
    async def _run():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
            return await c.get(path)

    return asyncio.run(_run())


def test_active_jobs_endpoint_lists_processing_and_queued_only():
    app = FastAPI()
    app.include_router(jobs_router)

    state_jobs.clear()
    state_jobs["job-queued-1"] = {
        "status": "queued",
        "url": "https://youtu.be/abc123",
        "logs": ["Job job-queued-1 queued."],
        "user_id": None,
    }
    state_jobs["job-run-1"] = {
        "status": "processing",
        "cmd": ["python", "main.py", "-i", "/uploads/job-run-1_Podcast_Episode.mp4"],
        "logs": [
            "🔥 Found 3 clips!",
            "CLIP_READY 0 clip_1.mp4",
            "TRACKING {\"frame\":1}",
            "🎬 Rendering clip 2 with Remotion...",
        ],
        "user_id": None,
    }
    state_jobs["job-done-1"] = {
        "status": "completed",
        "logs": ["Done"],
        "user_id": None,
    }
    state_jobs["job-fail-1"] = {
        "status": "failed",
        "logs": ["Error"],
        "user_id": None,
    }

    try:
        res = _get(app, "/api/jobs/active")
        assert res.status_code == 200
        body = res.json()
        assert body["running"] == 1
        assert body["queued"] == 1
        assert [j["job_id"] for j in body["jobs"]] == ["job-run-1", "job-queued-1"]

        running = body["jobs"][0]
        assert running["title"] == "Podcast_Episode.mp4"
        assert running["clips_ready"] == 1
        assert running["total_clips"] == 3
        assert "Rendering clip 2" in running["last_log"]

        queued = body["jobs"][1]
        assert queued["title"] == "https://youtu.be/abc123"
        assert queued["status"] == "queued"
    finally:
        state_jobs.clear()
