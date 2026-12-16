"""OPT15: full-screen cutaway cues hide subtitles; overlay cards keep the band."""

import os
import sys
import unittest

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from pipeline import dynamic_captions as dc  # noqa: E402


def _transcript():
    phrases = [
        "one two three", "four five six", "seven eight nine",
        "ten eleven twelve", "thirteen fourteen fifteen", "sixteen seventeen eighteen",
    ]
    words = []
    t = 0.0
    for sentence in phrases:
        for token in sentence.split():
            words.append({"word": " " + token, "start": t, "end": t + 0.35})
            t += 0.4
        t += 0.3
    return {"segments": [{"words": words}]}


BUILDERS = (
    ("dynamic", lambda tr, cues: dc.build_dynamic_plan(tr, 0, 15, motion_cues=cues)),
    ("cinematic", lambda tr, cues: dc.build_cinematic_plan(tr, 0, 15, motion_cues=cues)),
    ("beveled", lambda tr, cues: dc.build_beveled_cutout_plan(tr, 0, 15, motion_cues=cues)),
    ("slime", lambda tr, cues: dc.build_slime_drip_plan(tr, 0, 15, motion_cues=cues)),
    ("neon", lambda tr, cues: dc.build_neon_scribble_plan(tr, 0, 15, motion_cues=cues)),
)


class CutawayHideTests(unittest.TestCase):
    def test_cutaway_helper_boundaries(self):
        cues = [{"mode": "cutaway", "start_offset": 2.0, "duration": 1.0}]
        self.assertTrue(dc._cutaway_covers_range(cues, 2.2, 2.8))
        self.assertTrue(dc._cutaway_covers_range(cues, 2.8, 3.2))
        self.assertFalse(dc._cutaway_covers_range(cues, 2.9, 3.5))
        self.assertFalse(dc._cutaway_covers_range(cues, 3.05, 3.4))
        self.assertFalse(dc._cutaway_covers_range(cues, 0.5, 1.5))
        overlay = [{"mode": "overlay_card", "start_offset": 2.0, "duration": 1.0}]
        self.assertFalse(dc._cutaway_covers_range(overlay, 2.2, 2.8))

    def test_all_five_presets_skip_phrases_under_cutaway(self):
        tr = _transcript()
        cutaway = [{"mode": "cutaway", "start_offset": 2.0, "duration": 1.2}]
        for name, build in BUILDERS:
            with self.subTest(preset=name):
                baseline = build(tr, None)["phrases"]
                self.assertGreater(len(baseline), 2, name)
                hidden = build(tr, cutaway)["phrases"]
                self.assertLess(len(hidden), len(baseline), name)
                self.assertGreater(len(hidden), 0, name)
                for phrase in hidden:
                    p_start = phrase["startMs"] / 1000.0
                    p_end = phrase["endMs"] / 1000.0
                    self.assertFalse(
                        dc._cutaway_covers_range(cutaway, p_start, p_end),
                        (name, p_start, p_end),
                    )
                # phrases before and after the cutaway still survive
                self.assertTrue(any(p["endMs"] / 1000.0 <= 2.0 for p in hidden), name)
                self.assertTrue(any(p["startMs"] / 1000.0 >= 3.2 for p in hidden), name)

    def test_overlay_card_keeps_phrases_in_the_band(self):
        tr = _transcript()
        overlay = [{"mode": "overlay_card", "start_offset": 2.0, "duration": 1.2}]
        for name, build in BUILDERS:
            with self.subTest(preset=name):
                baseline = build(tr, None)["phrases"]
                kept = build(tr, overlay)["phrases"]
                self.assertEqual(len(kept), len(baseline), name)


if __name__ == "__main__":
    unittest.main()
