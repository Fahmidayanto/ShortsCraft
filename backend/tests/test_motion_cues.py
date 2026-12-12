"""Contract tests for the bang-motion cue pipeline (Phase 3 -> Phase 5)."""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from hooks import agent_hook  # noqa: E402


def _cue(**overrides):
    cue = {
        "id": "cue_1",
        "template": "stat_compare",
        "mode": "cutaway",
        "start_offset": 8.4,
        "duration": 4.0,
        "data": {"kicker": "PORTFOLIO RETURN 2026", "left_value": "-8%"},
    }
    cue.update(overrides)
    return cue


class SanitizeMotionCuesTests(unittest.TestCase):
    def test_keeps_a_valid_cue(self):
        cues = agent_hook.sanitize_motion_cues([_cue()])
        self.assertEqual(len(cues), 1)
        self.assertEqual(cues[0]["template"], "stat_compare")
        self.assertEqual(cues[0]["mode"], "cutaway")
        self.assertEqual(cues[0]["start_offset"], 8.4)

    def test_caps_at_two_cues_and_clamps_duration_and_start(self):
        cues = agent_hook.sanitize_motion_cues([
            _cue(id="a", start_offset=1.0, duration=99),
            _cue(id="b", start_offset=30.0, duration=3.0),
            _cue(id="c", start_offset=60.0, duration=3.0),
        ])
        self.assertEqual(len(cues), 2)
        self.assertEqual(cues[0]["duration"], agent_hook.MOTION_CUE_MAX_DURATION)
        self.assertEqual(cues[0]["start_offset"], agent_hook.MOTION_CUE_MIN_START)

    def test_drops_unknown_templates_and_overlapping_cues(self):
        self.assertEqual(agent_hook.sanitize_motion_cues([_cue(template="hologram")]), [])
        self.assertEqual(len(agent_hook.sanitize_motion_cues([
            _cue(id="a", start_offset=8.0, duration=4.0),
            _cue(id="b", start_offset=12.0, duration=4.0),
        ])), 1)

    def test_keeps_the_cue_inside_the_clip_tail_guard(self):
        cues = agent_hook.sanitize_motion_cues([_cue(start_offset=500.0, duration=4.0)], 20.0)
        self.assertEqual(len(cues), 1)
        self.assertLessEqual(
            cues[0]["start_offset"] + cues[0]["duration"], 20.0 - agent_hook.MOTION_CUE_TAIL_GUARD
        )

    def test_tolerates_broken_input(self):
        self.assertEqual(agent_hook.sanitize_motion_cues(None), [])
        self.assertEqual(agent_hook.sanitize_motion_cues("nope"), [])
        self.assertEqual(agent_hook.sanitize_motion_cues([None, 5, {"template": "stat_compare"}]), [])

    def test_bounds_text_length_and_keeps_only_scalar_fields(self):
        cues = agent_hook.sanitize_motion_cues([
            _cue(data={"kicker": "x" * 400, "items": ["a", "b"], "nested": {"a": 1}})
        ])
        data = cues[0]["data"]
        self.assertEqual(len(data["kicker"]), 240)
        self.assertEqual(data["items"], ["a", "b"])
        self.assertNotIn("nested", data)


class SubmitAgentClipsTests(unittest.TestCase):
    def test_motion_cues_survive_the_override_write(self):
        with tempfile.TemporaryDirectory() as tmp:
            agent_hook.submit_agent_clips(tmp, [{
                "start": 0.0,
                "end": 40.0,
                "title": "Clip",
                "viral_hook_text": "Hook",
                "motion_cues": [_cue(), _cue(id="bad", template="hologram")],
            }])
            with open(os.path.join(tmp, "agent_clips_override.json"), encoding="utf-8") as handle:
                payload = json.load(handle)
            cues = payload["shorts"][0]["motion_cues"]
            self.assertEqual(len(cues), 1)
            self.assertEqual(cues[0]["template"], "stat_compare")


class AnchorSnapTests(unittest.TestCase):
    """anchor_phrase moves a cue onto the exact second the phrase is spoken."""

    @staticmethod
    def _transcript(words, start=0.0, end=120.0, with_words=True):
        segment = {"start": start, "end": end, "text": " ".join(token for token, _ in words)}
        if with_words:
            segment["words"] = [
                {"word": token, "start": at, "end": at + 0.25} for token, at in words
            ]
        return {"segments": [segment]}

    def test_snap_exact_anchor_phrase_updates_start_offset(self):
        transcript = {
            "segments": [{
                "start": 2804.9, "end": 2900.0,
                "text": "jadi diskonnya jadi 750 persen",
                "words": [
                    {"word": "jadi", "start": 2864.4, "end": 2864.8},
                    {"word": "diskonnya", "start": 2865.2, "end": 2865.6},
                    {"word": "jadi", "start": 2865.6, "end": 2865.9},
                    {"word": "750", "start": 2866.0, "end": 2866.4},
                    {"word": "persen", "start": 2866.5, "end": 2867.0},
                ],
            }]
        }
        cues = [dict(_cue(), anchor_phrase="diskonnya jadi 750", start_offset=54.0)]
        snapped = agent_hook.snap_motion_cues_to_transcript(cues, transcript, 2804.9, 2900.0)
        self.assertEqual(len(snapped), 1)
        self.assertAlmostEqual(snapped[0]["start_offset"], 60.15, places=3)
        self.assertEqual(snapped[0]["anchor_phrase"], "diskonnya jadi 750")

    def test_snap_ignores_case_and_punctuation(self):
        transcript = self._transcript([("beli", 10.0), ("twitter.", 10.4), ("sekarang", 10.9)])
        cues = [dict(_cue(), anchor_phrase="Beli Twitter!", start_offset=12.0)]
        snapped = agent_hook.snap_motion_cues_to_transcript(cues, transcript, 0.0, 60.0)
        self.assertAlmostEqual(snapped[0]["start_offset"], 9.85, places=3)

    def test_snap_fuzzy_match_and_nearest_disambiguation(self):
        transcript = self._transcript([
            ("harga", 10.0), ("beli", 10.4), ("twitter", 10.9),
            ("harga", 40.0), ("beli", 40.4), ("twitter", 40.9),
        ])

        # Same phrase twice: the occurrence nearest the curated offset wins.
        nearest = agent_hook.snap_motion_cues_to_transcript(
            [dict(_cue(), anchor_phrase="harga beli twitter", start_offset=38.0)],
            transcript, 0.0, 60.0)
        self.assertAlmostEqual(nearest[0]["start_offset"], 39.85, places=3)

        # One word off: fuzzy window match still finds the phrase.
        fuzzy = agent_hook.snap_motion_cues_to_transcript(
            [dict(_cue(), anchor_phrase="harga beli face", start_offset=12.0)],
            transcript, 0.0, 60.0)
        self.assertAlmostEqual(fuzzy[0]["start_offset"], 9.85, places=3)

    def test_snap_fuzzy_window_covers_the_tail_of_the_clip(self):
        transcript = self._transcript([("harga", 10.0), ("beli", 10.4), ("twitter", 10.9)])
        snapped = agent_hook.snap_motion_cues_to_transcript(
            [dict(_cue(), anchor_phrase="harga beli face", start_offset=20.0)],
            transcript, 0.0, 60.0)
        self.assertAlmostEqual(snapped[0]["start_offset"], 9.85, places=3)

    def test_snap_falls_back_cleanly_when_unmatched_or_missing_words(self):
        transcript = self._transcript([("harga", 10.0), ("naik", 10.5)])

        without_anchor = agent_hook.snap_motion_cues_to_transcript(
            [dict(_cue(), start_offset=20.0)], transcript, 0.0, 60.0)
        self.assertAlmostEqual(without_anchor[0]["start_offset"], 20.0, places=3)

        unmatched = agent_hook.snap_motion_cues_to_transcript(
            [dict(_cue(), anchor_phrase="tidak ada", start_offset=20.0)], transcript, 0.0, 60.0)
        self.assertAlmostEqual(unmatched[0]["start_offset"], 20.0, places=3)

        # Segments without word timestamps are interpolated, not dropped.
        interpolated = agent_hook.snap_motion_cues_to_transcript(
            [dict(_cue(), anchor_phrase="beta", start_offset=20.0)],
            self._transcript([("alpha", 10.0), ("beta", 10.6667), ("gamma", 11.3333)],
                             start=10.0, end=12.0, with_words=False),
            0.0, 60.0)
        self.assertAlmostEqual(interpolated[0]["start_offset"], 10.517, places=3)

    def test_snap_preserves_guardrails_and_anti_overlap(self):
        transcript = self._transcript([("harga", 10.0), ("naik", 10.5)])

        # Two cues snapping onto the same moment collide: one is dropped.
        collided = agent_hook.snap_motion_cues_to_transcript([
            dict(_cue(), id="a", anchor_phrase="harga", start_offset=8.0),
            dict(_cue(), id="b", anchor_phrase="harga", start_offset=30.0),
        ], transcript, 0.0, 60.0)
        self.assertEqual(len(collided), 1)

        # A cue that lands before the minimum start is clamped, not dropped.
        early = agent_hook.snap_motion_cues_to_transcript(
            [dict(_cue(), anchor_phrase="harga", start_offset=5.0)],
            self._transcript([("harga", 1.0)]), 0.0, 60.0)
        self.assertAlmostEqual(early[0]["start_offset"], agent_hook.MOTION_CUE_MIN_START, places=3)


class RenderPayloadTests(unittest.TestCase):
    """The render service only receives cues when motion graphics is enabled."""

    def test_every_remotion_renderer_accepts_motion_cues(self):
        import inspect

        from pipeline import dynamic_captions

        for name in (
            "render_multi_style",
            "render_cinematic",
            "render_beveled_cutout",
            "render_slime_drip",
            "render_neon_scribble",
        ):
            signature = inspect.signature(getattr(dynamic_captions, name))
            self.assertIn("motion_cues", signature.parameters, name)
            self.assertIsNone(signature.parameters["motion_cues"].default, name)

    def test_apply_motion_cues_respects_the_env_gate(self):
        from pipeline import dynamic_captions

        payload = {"props": {}}
        with patch.dict(os.environ, {"MOTION_GRAPHICS": "1"}):
            dynamic_captions._apply_motion_cues(payload, [_cue()])
        self.assertEqual(len(payload["props"]["motionCues"]), 1)

        gated = {"props": {}}
        with patch.dict(os.environ, {"MOTION_GRAPHICS": "0"}):
            dynamic_captions._apply_motion_cues(gated, [_cue()])
        self.assertNotIn("motionCues", gated["props"])

    def _render(self, motion_cues, motion_graphics="1"):
        from pipeline import dynamic_captions

        captured = {}

        class FakeResponse:
            def __init__(self, payload):
                self._payload = payload

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def read(self):
                return json.dumps(self._payload).encode()

        rendered_file = tempfile.NamedTemporaryFile(suffix=".mp4", delete=False)
        rendered_file.close()

        def fake_urlopen(request, timeout=None):
            url = getattr(request, "full_url", "") or ""
            if url.endswith("/render"):
                captured["body"] = json.loads(request.data.decode())
                return FakeResponse({"renderId": "r1"})
            return FakeResponse({"status": "done", "outputUrl": rendered_file.name})

        probe = subprocess.CompletedProcess(
            args=[], returncode=0,
            stdout=json.dumps({"streams": [{
                "width": 1080, "height": 1920, "avg_frame_rate": "30/1", "duration": "40"
            }]}),
        )
        plan = {"fontFamily": "Inter", "phrases": []}

        with patch.dict(os.environ, {"MOTION_GRAPHICS": motion_graphics}), \
                patch("subprocess.run", return_value=probe), \
                patch("urllib.request.urlopen", side_effect=fake_urlopen):
            with tempfile.TemporaryDirectory() as tmp:
                video = os.path.join(tmp, "job_clip_1.mp4")
                with open(video, "wb") as handle:
                    handle.write(b"0")
                dynamic_captions.render_multi_style(
                    video, plan, os.path.join(tmp, "out.mp4"), motion_cues=motion_cues
                )

        return captured["body"]

    def test_cues_reach_the_render_service_when_enabled(self):
        body = self._render([_cue()], motion_graphics="1")
        self.assertEqual(len(body["props"]["motionCues"]), 1)
        self.assertEqual(body["props"]["motionCues"][0]["template"], "stat_compare")

    def test_cues_are_dropped_when_motion_graphics_is_off(self):
        body = self._render([_cue()], motion_graphics="0")
        self.assertNotIn("motionCues", body["props"])


if __name__ == "__main__":
    unittest.main()
