import json
import os
import shutil
import tempfile
import pytest
from hooks import agent_hook


def test_publish_and_override():
    test_dir = tempfile.mkdtemp(prefix="test_agent_hook_")
    try:
        sample_transcript = {
            "segments": [
                {"start": 1.0, "end": 4.5, "text": "Hook sentence"},
                {"start": 5.0, "end": 12.0, "text": "Payload story"}
            ]
        }
        published_path = agent_hook.publish_transcript_hook(test_dir, sample_transcript, 15.0, "Test Hook Video")
        assert os.path.exists(published_path)

        with open(published_path, "r", encoding="utf-8") as f:
            payload = json.load(f)
        assert payload["target_clips"] == 3
        assert payload["min_seconds"] == 60.0
        assert payload["max_seconds"] == 90.0
        assert payload["language"] == "id"
        assert "topic_focus" in payload
        assert "curation_focus" in payload

        # Check latest hook file
        latest_info = agent_hook.get_latest_hook_info()
        assert latest_info is not None
        assert latest_info["target_clips"] == 3
        assert latest_info["min_seconds"] == 60.0
        assert latest_info["max_seconds"] == 90.0
        assert latest_info["language"] == "id"

        # Initially no override
        assert agent_hook.check_agent_override(test_dir, wait_secs=0) is None

        # Inject override
        clips = [
            {"start": 1.0, "end": 12.0, "title": "Injected Clip", "virality_score": 98}
        ]
        override_file = agent_hook.submit_agent_clips(test_dir, clips)
        assert os.path.exists(override_file)

        # Now override should be detected
        res = agent_hook.check_agent_override(test_dir)
        assert res is not None
        assert len(res["shorts"]) == 1
        assert res["shorts"][0]["title"] == "Injected Clip"
        assert "viral_hook_text" in res["shorts"][0]
        assert len(res["shorts"][0]["viral_hook_text"]) > 0
    finally:
        shutil.rmtree(test_dir, ignore_errors=True)


def test_publish_with_custom_and_env_config(monkeypatch):
    test_dir = tempfile.mkdtemp(prefix="test_agent_hook_env_")
    try:
        monkeypatch.setenv("CLIP_TARGET_MIN", "5")
        monkeypatch.setenv("CLIP_MIN_SECONDS", "30.0")
        monkeypatch.setenv("CLIP_MAX_SECONDS", "75.0")
        monkeypatch.setenv("TOPIC_FOCUS", "AI News")
        monkeypatch.setenv("CURATION_FOCUS", "High Energy")
        monkeypatch.setenv("WHISPER_LANGUAGE", "en")

        sample_transcript = {"segments": [{"start": 0.0, "end": 5.0, "text": "Hello world"}]}
        published_path = agent_hook.publish_transcript_hook(test_dir, sample_transcript, 10.0)

        with open(published_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        assert data["target_clips"] == 5
        assert data["min_seconds"] == 30.0
        assert data["max_seconds"] == 75.0
        assert data["topic_focus"] == "AI News"
        assert data["curation_focus"] == "High Energy"
        assert data["language"] == "en"

        # Test explicit argument override
        test_dir_arg = tempfile.mkdtemp(prefix="test_agent_hook_arg_")
        try:
            p_arg = agent_hook.publish_transcript_hook(
                test_dir_arg,
                sample_transcript,
                10.0,
                target_clips=10,
                min_seconds=15.0,
                max_seconds=45.0,
                topic_focus="Crypto",
                curation_focus="Punchlines",
                language="id",
            )
            with open(p_arg, "r", encoding="utf-8") as f:
                d_arg = json.load(f)
            assert d_arg["target_clips"] == 10
            assert d_arg["min_seconds"] == 15.0
            assert d_arg["max_seconds"] == 45.0
            assert d_arg["topic_focus"] == "Crypto"
            assert d_arg["curation_focus"] == "Punchlines"
            assert d_arg["language"] == "id"
        finally:
            shutil.rmtree(test_dir_arg, ignore_errors=True)
    finally:
        shutil.rmtree(test_dir, ignore_errors=True)


def test_claim_and_release_agent_review():
    test_dir = tempfile.mkdtemp(prefix="test_agent_lock_")
    try:
        assert not agent_hook.is_agent_review_active(test_dir)
        lock_file = agent_hook.claim_agent_review(test_dir, claimed_by="test_agent", ttl_seconds=60)
        assert os.path.exists(lock_file)
        assert agent_hook.is_agent_review_active(test_dir)

        # Release
        released = agent_hook.release_agent_review(test_dir)
        assert released
        assert not os.path.exists(lock_file)
        assert not agent_hook.is_agent_review_active(test_dir)
    finally:
        shutil.rmtree(test_dir, ignore_errors=True)


def test_atomic_submit_and_source_priority_guard():
    test_dir = tempfile.mkdtemp(prefix="test_agent_priority_")
    try:
        # 1. Antigravity Agent claims and submits
        agent_hook.claim_agent_review(test_dir)
        assert agent_hook.is_agent_review_active(test_dir)

        agent_clips = [
            {"start": 10.0, "end": 40.0, "title": "Agent Curated Clip", "virality_score": 99}
        ]
        ov_path = agent_hook.submit_agent_clips(test_dir, agent_clips, source="local_agent_antigravity")
        assert os.path.exists(ov_path)
        # Lock should be released automatically
        assert not agent_hook.is_agent_review_active(test_dir)

        with open(ov_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        assert data["source"] == "local_agent_antigravity"
        assert data["shorts"][0]["title"] == "Agent Curated Clip"

        # 2. Groq fallback tries to overwrite concurrent with agent
        groq_clips = [
            {"start": 0.0, "end": 30.0, "title": "Groq Fallback Clip", "virality_score": 80}
        ]
        ov_path2 = agent_hook.submit_agent_clips(test_dir, groq_clips, source="watcher_groq_fallback")
        assert ov_path2 == ov_path

        # Verify Groq did NOT overwrite Antigravity Agent
        with open(ov_path, "r", encoding="utf-8") as f:
            data_after = json.load(f)
        assert data_after["source"] == "local_agent_antigravity"
        assert data_after["shorts"][0]["title"] == "Agent Curated Clip"
    finally:
        shutil.rmtree(test_dir, ignore_errors=True)



