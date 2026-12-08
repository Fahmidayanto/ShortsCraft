import asyncio
import ast
import json
import os
import httpx
from fastapi import FastAPI

from hooks import agent_hook, watch_hook
from routers import agent_hook as agent_hook_router


class _SyncASGIClient:
    """Version-independent FastAPI test helper compatible with httpx >= 0.28."""

    def __init__(self, app: FastAPI):
        self._app = app

    def request(self, method: str, path: str, **kwargs) -> httpx.Response:
        async def _run():
            transport = httpx.ASGITransport(app=self._app)
            async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
                return await client.request(method, path, **kwargs)

        return asyncio.run(_run())

    def get(self, path: str, **kwargs) -> httpx.Response:
        return self.request("GET", path, **kwargs)

    def post(self, path: str, **kwargs) -> httpx.Response:
        return self.request("POST", path, **kwargs)


def _build_client() -> _SyncASGIClient:
    app = FastAPI()
    app.include_router(agent_hook_router.router)
    return _SyncASGIClient(app)


def test_router_token_auth_and_status(monkeypatch, tmp_path):
    monkeypatch.setenv("OUTPUT_DIR", str(tmp_path))
    monkeypatch.setenv("AGENT_HOOK_TOKEN", "secret-token-123")
    client = _build_client()

    # Missing token -> 401
    r = client.get("/api/agent-hook/status")
    assert r.status_code == 401

    # Wrong token -> 401
    r = client.get("/api/agent-hook/status", headers={"X-Agent-Hook-Token": "wrong"})
    assert r.status_code == 401

    # Correct token -> 200
    r = client.get("/api/agent-hook/status", headers={"X-Agent-Hook-Token": "secret-token-123"})
    assert r.status_code == 200
    assert r.json()["ok"] is True
    assert r.json()["auth_required"] is True


def test_router_rejects_path_traversal(monkeypatch, tmp_path):
    monkeypatch.setenv("OUTPUT_DIR", str(tmp_path))
    monkeypatch.setenv("AGENT_HOOK_TOKEN", "tok")
    client = _build_client()
    headers = {"X-Agent-Hook-Token": "tok"}

    r = client.post("/api/agent-hook/claim/..evil", headers=headers)
    assert r.status_code == 400

    r = client.get("/api/agent-hook/jobs/job$bad", headers=headers)
    assert r.status_code == 400


def test_router_full_lifecycle_latest_claim_submit_release(monkeypatch, tmp_path):
    monkeypatch.setenv("OUTPUT_DIR", str(tmp_path))
    monkeypatch.setenv("AGENT_HOOK_TOKEN", "colab-token")
    client = _build_client()
    headers = {"X-Agent-Hook-Token": "colab-token"}

    # No hook yet -> 404
    assert client.get("/api/agent-hook/latest", headers=headers).status_code == 404

    job_dir = tmp_path / "job_colab_01"
    transcript = {"segments": [{"start": 0.0, "end": 12.0, "text": "Solusi cepat untuk setup Colab."}]}
    agent_hook.publish_transcript_hook(str(job_dir), transcript, 45.0, "Colab Test")

    # Latest returns transcript + metadata
    r_latest = client.get("/api/agent-hook/latest", headers=headers)
    assert r_latest.status_code == 200
    body = r_latest.json()
    assert body["job_id"] == "job_colab_01"
    assert body["claimed"] is False
    assert body["override_exists"] is False
    assert len(body["transcript_data"]["segments"]) == 1

    # Claim lock
    r_claim = client.post(
        "/api/agent-hook/claim/job_colab_01",
        headers=headers,
        json={"claimed_by": "antigravity", "ttl_seconds": 120},
    )
    assert r_claim.status_code == 200
    assert agent_hook.is_agent_review_active(str(job_dir))

    # Reject invalid clip bounds (end <= start) -> 422
    r_bad = client.post(
        "/api/agent-hook/submit/job_colab_01",
        headers=headers,
        json={"clips": [{"start": 10.0, "end": 5.0, "title": "Bad"}]},
    )
    assert r_bad.status_code == 422

    # Valid submit writes override and releases lock
    r_sub = client.post(
        "/api/agent-hook/submit/job_colab_01",
        headers=headers,
        json={
            "clips": [
                {
                    "start": 0.0,
                    "end": 12.0,
                    "title": "Colab Clip 1",
                    "viral_hook_text": "Setup Colab GPU Anti Ribet 🔥",
                }
            ]
        },
    )
    assert r_sub.status_code == 200
    assert r_sub.json()["count"] == 1
    assert not agent_hook.is_agent_review_active(str(job_dir))

    r_latest2 = client.get("/api/agent-hook/latest", headers=headers)
    assert r_latest2.json()["override_exists"] is True


def test_auto_switch_colab_active_vs_unreachable_fallback(monkeypatch, tmp_path):
    session_path = str(tmp_path / "colab_session.json")
    monkeypatch.delenv("AGENT_HOOK_REMOTE_URL", raising=False)
    monkeypatch.delenv("COLAB_BACKEND_URL", raising=False)
    monkeypatch.delenv("AGENT_HOOK_MODE", raising=False)
    monkeypatch.setattr(agent_hook, "COLAB_SESSION_FILE", session_path)
    agent_hook._HEALTH_CACHE.clear()

    # 1. No session -> local
    res_local = agent_hook.resolve_hook_target(mode="auto")
    assert res_local["mode"] == "local"
    assert res_local["reason"] == "no_colab_session"

    # 2. Save session + healthy -> remote (Colab Mode 2)
    agent_hook.save_colab_session("https://demo-test.trycloudflare.com/", token="tok123")
    monkeypatch.setattr(agent_hook, "_probe_remote_health", lambda url, **kw: True)
    res_remote = agent_hook.resolve_hook_target(mode="auto")
    assert res_remote["mode"] == "remote"
    assert res_remote["url"] == "https://demo-test.trycloudflare.com"
    assert res_remote["token"] == "tok123"

    # 3. Session exists but tunnel unreachable -> auto-fallback to local
    monkeypatch.setattr(agent_hook, "_probe_remote_health", lambda url, **kw: False)
    res_fb = agent_hook.resolve_hook_target(mode="auto")
    assert res_fb["mode"] == "local"
    assert res_fb["reason"] == "colab_unreachable_fallback_local"

    # 4. Forced local ignores active session
    monkeypatch.setattr(agent_hook, "_probe_remote_health", lambda url, **kw: True)
    res_forced = agent_hook.resolve_hook_target(mode="local")
    assert res_forced["mode"] == "local"
    assert res_forced["reason"] == "forced_local"

    # 5. Clear session -> back to local
    assert agent_hook.clear_colab_session(session_file=session_path) is True
    assert agent_hook.resolve_hook_target(mode="auto")["mode"] == "local"


def test_watch_hook_remote_mirror_and_auto_submit(monkeypatch, tmp_path):
    remote_calls = []

    def fake_remote_request(method, url, token="", json_body=None, **kw):
        remote_calls.append((method, url, token, json_body))
        if method == "GET" and url.endswith("/api/agent-hook/latest"):
            return {
                "job_id": "job_remote_99",
                "video_title": "Remote Podcast",
                "target_clips": 2,
                "min_seconds": 30.0,
                "max_seconds": 60.0,
                "language": "id",
                "timestamp": 1700000100.0,
                "claimed": False,
                "override_exists": False,
                "transcript_data": {
                    "job_id": "job_remote_99",
                    "segments": [{"start": 0.0, "end": 35.0, "text": "Ini transkrip dari Colab."}],
                },
            }
        return {"ok": True}

    monkeypatch.setattr(agent_hook, "_remote_request", fake_remote_request)
    monkeypatch.setattr(agent_hook, "COLAB_SESSION_FILE", str(tmp_path / "none.json"))

    target = {"mode": "remote", "url": "https://colab-demo.trycloudflare.com", "token": "t-abc"}
    seen = set()
    res = watch_hook.poll_remote_hook_once(
        target, seen_remote_jobs=seen, agent_mode=True, base_output_dir=str(tmp_path)
    )

    assert res["handled"] is True
    local_dir = res["local_job_dir"]
    assert os.path.isfile(os.path.join(local_dir, "agent_transcript_ready.json"))
    assert os.path.isfile(os.path.join(local_dir, agent_hook.COLAB_ORIGIN_FILE))
    # Verify --agent claimed lock remotely on Colab
    assert any(m == "POST" and "/api/agent-hook/claim/job_remote_99" in u for m, u, _, _ in remote_calls)

    # Now Antigravity calls standard submit_agent_clips(local_dir, clips) -> auto-POSTs to Colab!
    agent_hook.submit_agent_clips(
        local_dir,
        [{"start": 0.0, "end": 35.0, "title": "Curated Clip", "viral_hook_text": "Hook Keren 🔥"}],
    )
    assert any(m == "POST" and "/api/agent-hook/submit/job_remote_99" in u for m, u, _, _ in remote_calls)

    # Polling same job again is deduplicated
    res2 = watch_hook.poll_remote_hook_once(
        target, seen_remote_jobs=seen, agent_mode=False, base_output_dir=str(tmp_path)
    )
    assert res2["handled"] is False


def test_colab_notebook_is_valid_json():
    nb_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "ShortsCraft_Colab_A100.ipynb"))
    assert os.path.isfile(nb_path)
    with open(nb_path, "r", encoding="utf-8") as f:
        nb = json.load(f)
    assert nb["nbformat"] == 4
    assert len(nb["cells"]) >= 8
    code_cells = [c for c in nb["cells"] if c["cell_type"] == "code"]
    assert len(code_cells) == 8
    for cell in code_cells:
        ast.parse("".join(cell["source"]))
