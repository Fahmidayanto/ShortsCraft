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


def test_router_heartbeat_and_409_conflict_on_late_submit(monkeypatch, tmp_path):
    monkeypatch.setenv("OUTPUT_DIR", str(tmp_path))
    monkeypatch.setenv("AGENT_HOOK_TOKEN", "hb-token")
    client = _build_client()
    headers = {"X-Agent-Hook-Token": "hb-token"}

    job_dir = tmp_path / "job_hb_01"
    transcript = {"segments": [{"start": 0.0, "end": 15.0, "text": "Tes smart heartbeat."}]}
    agent_hook.publish_transcript_hook(str(job_dir), transcript, 45.0, "Heartbeat Test")

    # Heartbeat extends lock cleanly while waiting
    r_hb = client.post(
        "/api/agent-hook/heartbeat/job_hb_01",
        headers=headers,
        json={"claimed_by": "antigravity", "ttl_seconds": 180},
    )
    assert r_hb.status_code == 200
    assert r_hb.json()["alive"] is True
    assert r_hb.json()["already_overridden"] is False
    assert agent_hook.is_agent_review_active(str(job_dir))

    # Simulate Groq fallback taking over after lock expired
    agent_hook.submit_agent_clips(
        str(job_dir),
        [{"start": 0.0, "end": 15.0, "title": "Fallback Clip", "viral_hook_text": "Fallback"}],
        source="watcher_groq_fallback",
        mode="local",
    )

    # Subsequent heartbeat must report alive=False so laptop daemon exits
    r_hb2 = client.post(
        "/api/agent-hook/heartbeat/job_hb_01",
        headers=headers,
        json={"claimed_by": "antigravity", "ttl_seconds": 180},
    )
    assert r_hb2.status_code == 200
    assert r_hb2.json()["alive"] is False
    assert r_hb2.json()["already_overridden"] is True
    assert r_hb2.json()["override_source"] == "watcher_groq_fallback"

    # Late Antigravity submit must be rejected with 409 Conflict (no false 200 OK)
    r_late = client.post(
        "/api/agent-hook/submit/job_hb_01",
        headers=headers,
        json={
            "clips": [{"start": 0.0, "end": 15.0, "title": "Late Clip", "viral_hook_text": "Late"}],
            "source": "local_agent_antigravity",
        },
    )
    assert r_late.status_code == 409
    assert "watcher_groq_fallback" in r_late.json()["detail"]


def test_smart_heartbeat_activity_detection_and_loop(monkeypatch, tmp_path):
    job_dir = tmp_path / "job_live_01"
    job_dir.mkdir()
    brain_dir = tmp_path / "brain"
    conv_logs = brain_dir / "conv-123" / ".system_generated" / "logs"
    conv_logs.mkdir(parents=True)
    transcript_log = conv_logs / "transcript.jsonl"
    transcript_log.write_text('{"step": 1}\n', encoding="utf-8")

    now = 1_800_000_000.0
    # Fresh transcript -> active
    os.utime(transcript_log, (now - 10.0, now - 10.0))
    assert watch_hook.is_antigravity_agent_active(str(job_dir), max_idle_sec=150.0, brain_dir=str(brain_dir), now=now)

    # Stale transcript + fresh lock file ONLY -> MUST be False (lock writes must not self-renew!)
    os.utime(transcript_log, (now - 400.0, now - 400.0))
    lock_file = job_dir / agent_hook.AGENT_LOCK_FILE
    lock_file.write_text('{"expires_at": 9999999999}', encoding="utf-8")
    os.utime(lock_file, (now - 1.0, now - 1.0))
    assert not watch_hook.is_antigravity_agent_active(
        str(job_dir), max_idle_sec=150.0, brain_dir=str(brain_dir), now=now
    )

    # Heartbeat loop renews while active and stops when remote reports override
    renew_calls = []

    def fake_renew(out_dir, claimed_by="antigravity", ttl_seconds=180.0):
        renew_calls.append(ttl_seconds)
        if len(renew_calls) >= 2:
            return {"alive": False, "reason": "remote_already_overridden"}
        return {"alive": True, "ttl_seconds": ttl_seconds}

    monkeypatch.setattr(agent_hook, "renew_agent_review", fake_renew)
    os.utime(transcript_log, None)  # fresh right now

    stop_reason = watch_hook.run_heartbeat_loop(
        str(job_dir),
        interval_sec=0.05,
        lease_ttl_sec=180.0,
        max_idle_sec=150.0,
        max_total_sec=5.0,
        brain_dir=str(brain_dir),
        poll_step_sec=0.02,
    )
    assert stop_reason == "remote_already_overridden"
    assert len(renew_calls) == 2

    # renew_agent_review falls back to /claim if remote Colab predates /heartbeat (404)
    monkeypatch.delenv("AGENT_HOOK_MODE", raising=False)
    agent_hook.write_colab_origin(str(job_dir), "https://old-colab.trycloudflare.com", "tok", "job_live_01")
    monkeypatch.setattr(agent_hook, "COLAB_SESSION_FILE", str(tmp_path / "no_session.json"))
    fallback_urls = []

    def fake_req(method, url, token="", json_body=None, **kw):
        fallback_urls.append(url)
        if "/heartbeat/" in url:
            raise FileNotFoundError("404 old colab")
        return {"ok": True, "already_overridden": False}

    monkeypatch.setattr(agent_hook, "_remote_request", fake_req)
    monkeypatch.undo()  # restore real renew_agent_review
    monkeypatch.setattr(agent_hook, "COLAB_SESSION_FILE", str(tmp_path / "no_session.json"))
    monkeypatch.setattr(agent_hook, "_remote_request", fake_req)

    res = agent_hook.renew_agent_review(str(job_dir), ttl_seconds=180.0)
    assert res["alive"] is True
    assert any("/heartbeat/job_live_01" in u for u in fallback_urls)
    assert any("/claim/job_live_01" in u for u in fallback_urls)
