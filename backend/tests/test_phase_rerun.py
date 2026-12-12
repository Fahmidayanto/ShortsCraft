import asyncio
import importlib.util
import json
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
import routers.jobs as jobs_mod
from routers.jobs import _detect_available_phases, router as jobs_router


def _request(app: FastAPI, method: str, path: str, json_body=None) -> httpx.Response:
    async def _run():
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
            return await c.request(method, path, json=json_body)

    return asyncio.run(_run())


def _write_json(path: Path, data: dict) -> None:
    path.write_text(json.dumps(data), encoding="utf-8")


def _write_bytes(path: Path, payload: bytes = b"0" * 2048) -> None:
    path.write_bytes(payload)


def test_detect_available_phases_partial_and_complete(tmp_path: Path):
    job_id = "job-ckpt-1"
    job_dir = tmp_path / job_id
    job_dir.mkdir()

    # 1. Nothing on disk
    assert _detect_available_phases(job_id, str(job_dir), {}) == {
        "transcribe": False,
        "analysis": False,
        "clips": False,
        "remotion": False,
    }

    # 2. Source video only
    src_video = tmp_path / f"{job_id}_source.mp4"
    _write_bytes(src_video)
    job = {"cmd": ["python", "main.py", "-i", str(src_video), "-o", str(job_dir)]}
    assert _detect_available_phases(job_id, str(job_dir), job) == {
        "transcribe": True,
        "analysis": False,
        "clips": False,
        "remotion": False,
    }

    # 3. Source + transcript checkpoint
    _write_json(
        job_dir / ".transcript_checkpoint.json",
        {"source": {"name": src_video.name, "duration": 60.0}, "transcript": {"language": "id", "segments": [{"start": 0.0, "end": 5.0, "text": "hello"}]}},
    )
    assert _detect_available_phases(job_id, str(job_dir), job) == {
        "transcribe": True,
        "analysis": True,
        "clips": False,
        "remotion": False,
    }

    # 4. Source + transcript + metadata with shorts (no cut clips yet)
    _write_json(
        job_dir / "source_metadata.json",
        {
            "source_video": src_video.name,
            "transcript": {"language": "id", "segments": [{"start": 0.0, "end": 5.0, "text": "hello"}]},
            "shorts": [{"start": 0.0, "end": 15.0, "video_title_for_youtube_short": "Clip 1"}],
        },
    )
    assert _detect_available_phases(job_id, str(job_dir), job) == {
        "transcribe": True,
        "analysis": True,
        "clips": True,
        "remotion": False,
    }

    # 5. Complete checkpoints including raw_clip_1.mp4
    _write_bytes(job_dir / "raw_clip_1.mp4")
    assert _detect_available_phases(job_id, str(job_dir), job) == {
        "transcribe": True,
        "analysis": True,
        "clips": True,
        "remotion": True,
    }

    # 6. Source deleted, but metadata + raw clip remain -> remotion still available
    src_video.unlink()
    assert _detect_available_phases(job_id, str(job_dir), job) == {
        "transcribe": False,
        "analysis": False,
        "clips": False,
        "remotion": True,
    }


def test_get_status_includes_available_phases(tmp_path: Path):
    app = FastAPI()
    app.include_router(jobs_router)

    job_id = "job-status-phases"
    job_dir = tmp_path / job_id
    job_dir.mkdir()
    src_video = tmp_path / f"{job_id}_talk.mp4"
    _write_bytes(src_video)
    _write_json(
        job_dir / "agent_transcript_ready.json",
        {"language": "en", "segments": [{"start": 0.0, "end": 3.0, "text": "hi"}]},
    )

    state_jobs.clear()
    state_jobs[job_id] = {
        "status": "completed",
        "logs": ["Process finished successfully."],
        "output_dir": str(job_dir),
        "cmd": ["python", "main.py", "-i", str(src_video), "-o", str(job_dir)],
        "user_id": None,
        "result": {"clips": []},
    }

    try:
        res = _request(app, "GET", f"/api/status/{job_id}")
        assert res.status_code == 200
        body = res.json()
        assert body["status"] == "completed"
        assert body["available_phases"] == {
            "transcribe": True,
            "analysis": True,
            "clips": False,
            "remotion": False,
        }
    finally:
        state_jobs.clear()


def test_rerun_rejects_busy_invalid_and_missing_checkpoints(tmp_path: Path):
    app = FastAPI()
    app.include_router(jobs_router)

    job_id = "job-rerun-guards"
    job_dir = tmp_path / job_id
    job_dir.mkdir()
    src_video = tmp_path / f"{job_id}_demo.mp4"
    _write_bytes(src_video)

    state_jobs.clear()
    try:
        # Busy (processing) -> 409
        state_jobs[job_id] = {
            "status": "processing",
            "logs": ["Working..."],
            "output_dir": str(job_dir),
            "cmd": ["python", "main.py", "-i", str(src_video), "-o", str(job_dir)],
            "user_id": None,
        }
        res_busy = _request(app, "POST", f"/api/jobs/{job_id}/rerun", {"from_phase": "transcribe"})
        assert res_busy.status_code == 409

        # Busy (queued) -> 409
        state_jobs[job_id]["status"] = "queued"
        res_queued = _request(app, "POST", f"/api/jobs/{job_id}/rerun", {"from_phase": "transcribe"})
        assert res_queued.status_code == 409

        # Invalid phase -> 400
        state_jobs[job_id]["status"] = "failed"
        res_invalid = _request(app, "POST", f"/api/jobs/{job_id}/rerun", {"from_phase": "invalid_phase"})
        assert res_invalid.status_code == 400

        # Missing checkpoint (analysis without transcript, remotion without clips) -> 400
        res_no_tx = _request(app, "POST", f"/api/jobs/{job_id}/rerun", {"from_phase": "analysis"})
        assert res_no_tx.status_code == 400
        res_no_clips = _request(app, "POST", f"/api/jobs/{job_id}/rerun", {"from_phase": "remotion"})
        assert res_no_clips.status_code == 400
    finally:
        state_jobs.clear()


def test_rerun_enqueues_with_from_phase_and_env_overrides(tmp_path: Path, monkeypatch):
    app = FastAPI()
    app.include_router(jobs_router)

    job_id = "job-rerun-ok"
    job_dir = tmp_path / job_id
    job_dir.mkdir()
    src_video = tmp_path / f"{job_id}_podcast.mp4"
    _write_bytes(src_video)
    _write_json(
        job_dir / "podcast_metadata.json",
        {
            "source_video": src_video.name,
            "output_format": "vertical",
            "transcript": {"language": "id", "segments": [{"start": 0.0, "end": 4.0, "text": "test"}]},
            "shorts": [{"start": 0.0, "end": 20.0, "video_title_for_youtube_short": "Hook 1"}],
        },
    )
    _write_bytes(job_dir / "raw_clip_1.mp4")

    enqueued = []
    monkeypatch.setattr(jobs_mod, "_enqueue_job", lambda jid, prio=2: enqueued.append((jid, prio)))

    state_jobs.clear()
    state_jobs[job_id] = {
        "status": "completed",
        "logs": ["Done"],
        "output_dir": str(job_dir),
        "cmd": ["python", "main.py", "-i", str(src_video), "-o", str(job_dir)],
        "user_id": None,
        "error": "old error",
        "result": {"clips": [{"video_url": "/videos/old.mp4"}]},
    }

    try:
        # 1. Rerun from analysis with overrides -> clears stale result & error
        res = _request(
            app,
            "POST",
            f"/api/jobs/{job_id}/rerun",
            {
                "from_phase": "analysis",
                "language": "id",
                "target_clips": 5,
                "clip_min_seconds": 20,
                "clip_max_seconds": 60,
                "curation_focus": "hook",
                "topic_focus": "AI automation",
                "layouts": ["split"],
                "side_punch": True,
                "caption_preset": "hormozi",
                "auto_hook": True,
                "auto_hook_style": "classic",
            },
        )
        assert res.status_code == 200
        body = res.json()
        assert body["job_id"] == job_id
        assert body["status"] == "queued"
        assert body["from_phase"] == "analysis"
        assert body["available_phases"] == {
            "transcribe": True,
            "analysis": True,
            "clips": True,
            "remotion": True,
        }

        updated = state_jobs[job_id]
        assert updated["status"] == "queued"
        assert updated["result"] is None
        assert "error" not in updated
        assert updated["logs"] == [f"♻️ Re-running job {job_id} from phase: analysis..."]
        assert "--from-phase" in updated["cmd"]
        assert updated["cmd"][updated["cmd"].index("--from-phase") + 1] == "analysis"
        assert updated["cmd"][updated["cmd"].index("-o") + 1] == str(job_dir)
        assert "--format" in updated["cmd"]

        env = updated["env"]
        assert env["WHISPER_LANGUAGE"] == "id"
        assert env["TARGET_CLIPS"] == "5"
        assert env["CLIP_TARGET_MIN"] == "5"
        assert env["CLIP_TARGET_MAX"] == "5"
        assert env["CLIP_MIN_SECONDS"] == "20.0"
        assert env["CLIP_MAX_SECONDS"] == "60.0"
        assert env["CURATION_FOCUS"] == "hook"
        assert env["TOPIC_FOCUS"] == "AI automation"
        assert env["SPLIT_LAYOUT"] == "1"
        assert env["SIDE_PUNCH"] == "1"
        assert env["PUNCH_IN"] == "1"
        assert env["CAPTION_PRESET"] == "hormozi"
        assert env["AUTO_HOOK"] == "1"
        assert env["AUTO_HOOK_STYLE"] == "classic"
        assert enqueued == [(job_id, 2)]

        # 2. Rerun from remotion -> clears stale result and forwards start_clip / skip_existing
        state_jobs[job_id]["status"] = "completed"
        state_jobs[job_id]["result"] = {"clips": [{"video_url": "/videos/existing.mp4"}]}
        res_remotion = _request(
            app,
            "POST",
            f"/api/jobs/{job_id}/rerun",
            {
                "from_phase": "remotion",
                "caption_preset": "karaoke",
                "start_clip": 2,
                "skip_existing": True,
            },
        )
        assert res_remotion.status_code == 200
        assert state_jobs[job_id]["result"] is None
        rem_cmd = state_jobs[job_id]["cmd"]
        assert "--start-clip" in rem_cmd and rem_cmd[rem_cmd.index("--start-clip") + 1] == "2"
        assert "--skip-existing-clips" in rem_cmd
        rem_body = res_remotion.json()
        assert rem_body["clip_progress"]["total"] == 1
        assert rem_body["clip_progress"]["cut_done"] == [1]
        assert state_jobs[job_id]["cmd"][state_jobs[job_id]["cmd"].index("--from-phase") + 1] == "remotion"
        assert state_jobs[job_id]["env"]["CAPTION_PRESET"] == "karaoke"
        assert len(enqueued) == 2
    finally:
        state_jobs.clear()


def test_pick_metadata_json_prefers_non_empty_shorts_and_recovers_clips(tmp_path: Path, monkeypatch):
    from routers import jobs as jobs_mod

    job_id = "job-multi-meta-recover"
    job_dir = tmp_path / job_id
    job_dir.mkdir()

    # Secondary empty metadata (e.g. source_metadata.json) alongside real metadata with shorts
    _write_json(job_dir / "source_metadata.json", {"source_video": "source.mp4", "shorts": []})
    _write_json(
        job_dir / "Podcast_Talk_metadata.json",
        {
            "source_video": "Podcast_Talk.mp4",
            "shorts": [
                {"start": 10.0, "end": 75.0, "video_title_for_youtube_short": "Clip 1"},
                {"start": 100.0, "end": 170.0, "video_title_for_youtube_short": "Clip 2"},
            ],
        },
    )
    _write_bytes(job_dir / "subtitled_999_Podcast_Talk_clip_1.mp4")
    _write_bytes(job_dir / "subtitled_999_Podcast_Talk_clip_2.mp4")

    picked_path, picked_data = jobs_mod._pick_metadata_json(str(job_dir))
    assert picked_path is not None
    assert Path(picked_path).name == "Podcast_Talk_metadata.json"
    assert len(picked_data["shorts"]) == 2

    # Also test fallback when only source_metadata.json (empty shorts) + agent_clips_override.json exist
    job2_dir = tmp_path / "job-override-fallback"
    job2_dir.mkdir()
    _write_json(job2_dir / "source_metadata.json", {"source_video": "source.mp4", "shorts": []})
    _write_json(
        job2_dir / "agent_clips_override.json",
        {"shorts": [{"start": 5.0, "end": 65.0, "title": "Curated 1"}]},
    )
    _write_bytes(job2_dir / "subtitled_123_Real_Title_clip_1.mp4")
    p2, d2 = jobs_mod._pick_metadata_json(str(job2_dir))
    assert p2 is not None and len(d2["shorts"]) == 1
    assert jobs_mod._canonical_clip_file(str(job2_dir), "source", 0) == "subtitled_123_Real_Title_clip_1.mp4"

    # End-to-end _recover_jobs_from_disk() populates clips instead of []
    monkeypatch.setattr(jobs_mod, "OUTPUT_DIR", str(tmp_path))
    state_jobs.clear()
    try:
        jobs_mod._recover_jobs_from_disk()
        assert job_id in state_jobs
        assert len(state_jobs[job_id]["result"]["clips"]) == 2
        assert state_jobs[job_id]["result"]["clips"][0]["video_url"].endswith("subtitled_999_Podcast_Talk_clip_1.mp4")
    finally:
        state_jobs.clear()


def test_download_all_clips_handles_url_encoded_filenames(tmp_path: Path, monkeypatch):
    import io
    import zipfile
    from routers import jobs as jobs_mod

    app = FastAPI()
    app.include_router(jobs_router)

    job_id = "job-zip-encoded"
    job_dir = tmp_path / job_id
    job_dir.mkdir()

    clip_name = "subtitled_123_Bitcoin 40K, Harus Ngapain #1_clip_1.mp4"
    _write_bytes(job_dir / clip_name, b"fake-mp4-data")
    _write_json(
        job_dir / "Bitcoin 40K, Harus Ngapain #1_metadata.json",
        {
            "source_video": "Bitcoin 40K, Harus Ngapain #1.mp4",
            "shorts": [
                {
                    "start": 0.0,
                    "end": 60.0,
                    "video_url": jobs_mod._clip_video_url(job_id, clip_name) + "?v=99",
                }
            ],
        },
    )

    monkeypatch.setattr(jobs_mod, "OUTPUT_DIR", str(tmp_path))
    state_jobs.clear()
    try:
        res = _request(app, "GET", f"/api/jobs/{job_id}/download-all")
        assert res.status_code == 200
        with zipfile.ZipFile(io.BytesIO(res.content), "r") as zf:
            names = zf.namelist()
            assert len(names) == 1
            assert clip_name in names[0]

        # Also verify individual MP4 attachment download endpoint
        res_single = _request(app, "GET", f"/api/jobs/{job_id}/clips/0/download")
        assert res_single.status_code == 200
        assert res_single.headers.get("content-type", "").startswith("video/mp4")
        cd = res_single.headers.get("content-disposition", "")
        assert "attachment" in cd.lower() and ".mp4" in cd.lower()
        assert res_single.content == b"fake-mp4-data"
    finally:
        state_jobs.clear()
