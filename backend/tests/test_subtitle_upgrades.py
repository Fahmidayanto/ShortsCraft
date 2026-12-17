import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from engine.subtitles import generate_ass, get_caption_style  # noqa: E402
from pipeline import dynamic_captions as dc  # noqa: E402


def _sample_transcript():
    phrases = [
        "Grow your audience superfast",
        "Start 20 minutes daily",
        "Keep moving forward now",
        "Build steady momentum today",
    ]
    words = []
    t = 0.0
    for sentence in phrases:
        for token in sentence.split():
            words.append({"word": " " + token, "start": t, "end": t + 0.32})
            t += 0.35
        t += 0.3
    return {"segments": [{"words": words}]}


class SubtitleUpgradeTests(unittest.TestCase):
    def test_preset_aliases_resolve_to_split_contrast_and_kinetic_pop(self):
        self.assertEqual(get_caption_style("impact")["effect"], "split_contrast")
        self.assertEqual(get_caption_style("split_contrast")["effect"], "split_contrast")
        self.assertEqual(get_caption_style("minimalist")["effect"], "kinetic_pop")
        self.assertEqual(get_caption_style("kinetic_pop")["effect"], "kinetic_pop")

    def test_side_punch_multiline_wrap_works_without_index_error(self):
        tr = _sample_transcript()
        for builder, expected_mode in (
            (dc.build_split_contrast_plan, "split_contrast"),
            (dc.build_kinetic_pop_plan, "kinetic_pop"),
        ):
            with self.subTest(mode=expected_mode):
                plan = builder(
                    tr,
                    0.0,
                    10.0,
                    width=1080,
                    height=1920,
                    side_punch_ranges=[(0.0, 2.0, "right"), (2.0, 5.0, "left")],
                )
                self.assertEqual(plan["styleMode"], expected_mode)
                right_phrases = [p for p in plan["phrases"] if p["captionSide"] == "right"]
                left_phrases = [p for p in plan["phrases"] if p["captionSide"] == "left"]
                self.assertTrue(right_phrases)
                self.assertTrue(left_phrases)
                right_phrase = right_phrases[0]
                left_phrase = left_phrases[0]
                self.assertTrue(any(w["lineIndex"] > 0 for w in right_phrase["words"]))
                for w in right_phrase["words"]:
                    self.assertGreaterEqual(w["x"] - w["width"] / 2.0, 1080 * 0.5)
                for w in left_phrase["words"]:
                    self.assertLessEqual(w["x"] + w["width"] / 2.0, 1080 * 0.5)

    def test_centered_long_phrase_wraps_into_two_lines_cleanly(self):
        tr = {
            "segments": [
                {
                    "words": [
                        {"word": " Growth", "start": 0.0, "end": 0.25},
                        {"word": " builds", "start": 0.25, "end": 0.5},
                        {"word": " strong", "start": 0.5, "end": 0.75},
                        {"word": " habits", "start": 0.75, "end": 1.0},
                    ]
                }
            ]
        }
        with patch.object(dc, "_glyph_width", side_effect=lambda t, f, s: len(t) * s * 0.55):
            for builder, expected_lines in (
                (dc.build_split_contrast_plan, [0, 0, 1, 1]),
                (dc.build_kinetic_pop_plan, [0, 0, 1]),
            ):
                plan = builder(tr, 0.0, 2.0, width=1080, height=1920, fontsize=120)
                words = plan["phrases"][0]["words"]
                self.assertEqual([w["lineIndex"] for w in words], expected_lines)

    def test_cutaway_hides_and_overlay_keeps_band_and_split_uses_seam(self):
        tr = _sample_transcript()
        cutaway = [{"mode": "cutaway", "start_offset": 1.8, "duration": 1.8}]
        overlay = [{"mode": "overlay_card", "start_offset": 0.0, "duration": 6.0}]
        for builder in (dc.build_split_contrast_plan, dc.build_kinetic_pop_plan):
            base = builder(tr, 0.0, 10.0, width=1080, height=1920)
            hidden = builder(tr, 0.0, 10.0, width=1080, height=1920, motion_cues=cutaway)
            self.assertLess(len(hidden["phrases"]), len(base["phrases"]))

            overlaid = builder(tr, 0.0, 10.0, width=1080, height=1920, motion_cues=overlay)
            for phrase in overlaid["phrases"]:
                top = min(w["y"] - w["fontSize"] / 2.0 for w in phrase["words"])
                bottom = max(w["y"] + w["fontSize"] / 2.0 for w in phrase["words"])
                self.assertGreaterEqual(top, 1920 * 0.70 - 1.0)
                self.assertLessEqual(bottom, 1920 * 0.84 + 1.0)

            seam_plan = builder(tr, 0.0, 10.0, width=1080, height=1920, split_ranges=[(0.0, 2.0)])
            self.assertEqual(seam_plan["phrases"][0]["variant"], "seam")
            for w in seam_plan["phrases"][0]["words"]:
                self.assertEqual(w["y"], 1920 * 0.5)

    def test_generate_ass_strict_guard_writes_ass_when_video_output_path_missing(self):
        tr = _sample_transcript()
        with tempfile.TemporaryDirectory() as folder:
            ass_path = Path(folder) / "subs.ass"
            with patch("pipeline.dynamic_captions.render_split_contrast") as mock_render:
                res = generate_ass(
                    tr,
                    0.0,
                    5.0,
                    str(ass_path),
                    effect="split_contrast",
                    video_path="clip.mp4",
                    video_output_path=None,
                )
            mock_render.assert_not_called()
            self.assertTrue(res)
            self.assertTrue(ass_path.is_file())
            self.assertIn("[Script Info]", ass_path.read_text(encoding="utf-8-sig"))

            out_mp4 = Path(folder) / "out.mp4"
            with patch("pipeline.dynamic_captions.render_kinetic_pop", return_value=True) as mock_kpop:
                res_remotion = generate_ass(
                    tr,
                    0.0,
                    5.0,
                    str(ass_path),
                    effect="kinetic_pop",
                    video_path="clip.mp4",
                    video_output_path=str(out_mp4),
                )
            mock_kpop.assert_called_once()
            self.assertEqual(res_remotion, "remotion")


if __name__ == "__main__":
    unittest.main()
