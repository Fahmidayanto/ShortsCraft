import os
import shutil
import tempfile
import pytest
import agent_hook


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

