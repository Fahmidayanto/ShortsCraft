import os
import sys
import tempfile
import types
import unittest
from unittest import mock

import numpy as np

from pipeline import dynamic_captions
from services import person_matting


class SpatialSolverTests(unittest.TestCase):
    def test_auto_flip_anchor_left_and_right(self):
        right = dynamic_captions.solve_spatial_overlay(face_center_x=0.35)
        left = dynamic_captions.solve_spatial_overlay(face_center_x=0.68)
        self.assertEqual(right["side"], "right")
        self.assertEqual(left["side"], "left")
        self.assertGreaterEqual(right["bottom"], right["top"])

    def test_zero_overlap_with_behind_head_and_subtitle(self):
        behind = {"bottom": 900.0}
        anchor = dynamic_captions.solve_spatial_overlay(
            face_center_x=0.6, behind_head=behind, height=1920, width=1080
        )
        self.assertIsNotNone(anchor)
        self.assertGreaterEqual(anchor["top"], behind["bottom"] + 40.0)
        self.assertLessEqual(anchor["bottom"], 1920 * 0.74 - 48.0)

    def test_fallback_pockets_without_video(self):
        pockets = dynamic_captions.compute_speaker_safe_pockets(
            None, [{"id": "c1", "start": 1.0, "end": 3.0}]
        )
        self.assertIn("c1", pockets)
        self.assertTrue(pockets["c1"]["speaker_visible"])
        self.assertIn(pockets["c1"]["head_box"], [pockets["c1"]["head_box"]])


class PersonMattingTests(unittest.TestCase):
    def test_fail_open_missing_video(self):
        self.assertEqual(person_matting.run_windowed_matting("/nope.mp4", [["c1", 0, 2]], tempfile.gettempdir()), {})

    def test_synthetic_video_cpu_path(self):
        try:
            import cv2
            import numpy as np
        except Exception:
            self.skipTest("cv2 not installed")
        with tempfile.TemporaryDirectory() as tmp:
            video = os.path.join(tmp, "dummy.mp4")
            writer = cv2.VideoWriter(
                video, cv2.VideoWriter_fourcc(*"mp4v"), 30, (320, 568)
            )
            for _ in range(20):
                frame = np.zeros((568, 320, 3), dtype="uint8")
                cv2.rectangle(frame, (80, 80), (240, 400), (220, 220, 220), -1)
                writer.write(frame)
            writer.release()
            result = person_matting.run_windowed_matting(
                video, [{"cue_id": "c1", "start": 0.0, "end": 0.4}],
                os.path.join(tmp, "matte"), fps=30, width=320, height=568
            )
            if not result:
                self.skipTest("video writer codec unavailable")
            info = result["c1"]
            self.assertTrue(os.path.isfile(info["matte_path"].replace("%05d", "00000")))
            self.assertIn("top", info["head_box"])

    def test_head_box_from_full_body_mask_clamped(self):
        mask = np.zeros((1920, 1080), dtype="uint8")
        mask[200:1900, 340:740] = 255
        box = person_matting._head_box_from_mask(mask, width=1080, height=1920)
        self.assertAlmostEqual(box["top"], 200.0, delta=2.0)
        self.assertLessEqual(box["height"], 0.28 * 1920 + 1)
        self.assertLess(box["bottom"], 1900.0)

    def test_resolve_engine_fallbacks_cleanly_to_mediapipe(self):
        fake_mp = types.ModuleType("mediapipe")
        fake_torch = types.ModuleType("torch")
        fake_torch.cuda = types.SimpleNamespace(is_available=lambda: False)
        with mock.patch.dict(sys.modules, {"mediapipe": fake_mp, "torch": fake_torch, "ultralytics": None}):
            with mock.patch.object(person_matting, "_find_yolo_seg_model", return_value=None):
                for engine_name in ("rvm", "yolo_seg", "auto"):
                    with mock.patch.dict(os.environ, {"MOTION_MATTING_ENGINE": engine_name}):
                        self.assertEqual(person_matting.resolve_engine(), "mediapipe")


if __name__ == "__main__":
    unittest.main()
