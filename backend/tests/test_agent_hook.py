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
        assert "Injected Clip" in res["shorts"][0]["viral_hook_text"]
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


