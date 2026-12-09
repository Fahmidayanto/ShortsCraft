import asyncio
import importlib.util
import os
import sys
import types
import httpx
from fastapi import FastAPI

if importlib.util.find_spec("boto3") is None and "services.s3_uploader" not in sys.modules:
    _s3_stub = types.ModuleType("services.s3_uploader")
    _s3_stub.upload_job_artifacts = lambda *_a, **_kw: {}
    sys.modules["services.s3_uploader"] = _s3_stub

from routers import jobs as jobs_router


class _SyncClient:
    def __init__(self, app: FastAPI):
        self._app = app

    def request(self, method: str, path: str, **kwargs) -> httpx.Response:
        async def _run():
            transport = httpx.ASGITransport(app=self._app)
            async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as c:
                return await c.request(method, path, **kwargs)

        return asyncio.run(_run())

    def post(self, path: str, **kwargs) -> httpx.Response:
        return self.request("POST", path, **kwargs)


def _client() -> _SyncClient:
    app = FastAPI()
    app.include_router(jobs_router.router)
    return _SyncClient(app)


def test_chunked_upload_reassembly_and_idempotent_retry(monkeypatch, tmp_path):
    monkeypatch.setattr(jobs_router, "UPLOAD_DIR", str(tmp_path))
    monkeypatch.setattr(jobs_router, "BILLING_ENABLED", False)
    monkeypatch.setattr(jobs_router, "_media_duration_seconds", lambda _p: 42.5)
    jobs_router.pending_uploads.clear()

    client = _client()
    init = client.post("/api/uploads", json={"filename": "podcast.mp4"})
    assert init.status_code == 200
    uid = init.json()["upload_id"]

    part1 = b"AAAA_CHUNK_ONE_" * 100
    part2 = b"BBBB_CHUNK_TWO_" * 100

    # Chunk 1
    r1 = client.post(f"/api/uploads/{uid}/chunk?offset=0&final=false", content=part1)
    assert r1.status_code == 200
    assert r1.json()["bytes"] == len(part1)
    assert r1.json()["complete"] is False

    # Idempotent retry of Chunk 1 at same offset must NOT duplicate bytes
    r1_retry = client.post(f"/api/uploads/{uid}/chunk?offset=0&final=false", content=part1)
    assert r1_retry.status_code == 200
    assert r1_retry.json()["bytes"] == len(part1)

    # Out-of-order offset rejected with 409
    r_ooo = client.post(f"/api/uploads/{uid}/chunk?offset={len(part1) + 50}&final=false", content=part2)
    assert r_ooo.status_code == 409

    # Final chunk
    r2 = client.post(f"/api/uploads/{uid}/chunk?offset={len(part1)}&final=true", content=part2)
    assert r2.status_code == 200
    body = r2.json()
    assert body["complete"] is True
    assert body["bytes"] == len(part1) + len(part2)
    assert body["duration_seconds"] == 42.5

    slot = jobs_router.pending_uploads[uid]
    assert slot["complete"] is True
    with open(slot["path"], "rb") as f:
        assert f.read() == part1 + part2


def test_chunked_upload_rejects_unknown_and_unreadable_video(monkeypatch, tmp_path):
    monkeypatch.setattr(jobs_router, "UPLOAD_DIR", str(tmp_path))
    monkeypatch.setattr(jobs_router, "BILLING_ENABLED", False)
    monkeypatch.setattr(jobs_router, "_media_duration_seconds", lambda _p: 0.0)
    jobs_router.pending_uploads.clear()

    client = _client()
    assert client.post("/api/uploads/nonexistent/chunk?offset=0&final=true", content=b"123").status_code == 404

    uid = client.post("/api/uploads", json={"filename": "bad.mp4"}).json()["upload_id"]
    res = client.post(f"/api/uploads/{uid}/chunk?offset=0&final=true", content=b"not-a-video")
    assert res.status_code == 400
    assert jobs_router.pending_uploads[uid]["complete"] is False


def test_chunked_upload_enforces_max_size(monkeypatch, tmp_path):
    monkeypatch.setattr(jobs_router, "UPLOAD_DIR", str(tmp_path))
    monkeypatch.setattr(jobs_router, "BILLING_ENABLED", False)
    monkeypatch.setattr(jobs_router, "MAX_FILE_SIZE_MB", 1)
    jobs_router.pending_uploads.clear()

    client = _client()
    uid = client.post("/api/uploads", json={"filename": "huge.mp4"}).json()["upload_id"]
    big_chunk = b"x" * (1024 * 1024 + 10)
    res = client.post(f"/api/uploads/{uid}/chunk?offset=0&final=false", content=big_chunk)
    assert res.status_code == 413
    assert uid not in jobs_router.pending_uploads
