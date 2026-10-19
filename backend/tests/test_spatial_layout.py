"""Tests for spatial layout calculations."""

import unittest
from pipeline.spatial_layout import calculate_spatial_position, compute_clip_spatial_zones


class TestSpatialLayout(unittest.TestCase):

    def test_left_open_zone_when_subject_on_right(self):
        # Subject box on the right (xmin 0.60)
        box = {"xmin": 0.60, "ymin": 0.20, "width": 0.30, "height": 0.40}
        pos = calculate_spatial_position(box, canvas_width=1080, canvas_height=1920)
        self.assertEqual(pos["zone"], "left")
        self.assertEqual(pos["center_x"], int(1080 * 0.28))
        self.assertFalse(pos["is_depth"])

    def test_right_open_zone_when_subject_on_left(self):
        # Subject box on the left (xmin 0.10)
        box = {"xmin": 0.10, "ymin": 0.20, "width": 0.30, "height": 0.40}
        pos = calculate_spatial_position(box, canvas_width=1080, canvas_height=1920)
        self.assertEqual(pos["zone"], "right")
        self.assertEqual(pos["center_x"], int(1080 * 0.72))
        self.assertFalse(pos["is_depth"])

    def test_behind_subject_positioning(self):
        pos = calculate_spatial_position(None, canvas_width=1080, canvas_height=1920, preferred_zone="behind_subject")
        self.assertEqual(pos["zone"], "behind_subject")
        self.assertEqual(pos["center_x"], 540)
        self.assertEqual(pos["center_y"], int(1920 * 0.38))
        self.assertTrue(pos["is_depth"])

    def test_compute_clip_spatial_zones_behind(self):
        ranges = compute_clip_spatial_zones(duration=10.0, mode="behind_subject")
        self.assertEqual(len(ranges), 2)
        self.assertEqual(ranges[0]["zone"], "behind_subject")
        self.assertEqual(ranges[0]["end"], 4.5)
        self.assertEqual(ranges[1]["zone"], "spatial")

    def test_compute_clip_spatial_zones_hybrid_rhythmic(self):
        # Without transcript, hybrid mode generates behind_subject hook + rhythmic side punches
        ranges = compute_clip_spatial_zones(duration=30.0, mode="hybrid")
        self.assertTrue(len(ranges) >= 3)
        self.assertEqual(ranges[0]["zone"], "behind_subject")
        self.assertEqual(ranges[0]["end"], 3.5)
        # Verify that side zones (left or right) exist later in the video
        side_zones = [r for r in ranges if r["zone"] in ("left", "right")]
        self.assertTrue(len(side_zones) >= 1)

    def test_compute_clip_spatial_zones_hybrid_with_transcript(self):
        # With transcript segments
        dummy_transcript = {
            "segments": [
                {"start": 0.0, "end": 4.0, "text": "Hook awal yang menarik"},
                {"start": 10.0, "end": 14.0, "text": "Poin penting pertama hidup"},
                {"start": 20.0, "end": 24.0, "text": "Kunci sukses sebenarnya"}
            ]
        }
        ranges = compute_clip_spatial_zones(duration=30.0, mode="hybrid", transcript=dummy_transcript)
        self.assertEqual(ranges[0]["zone"], "behind_subject")
        # Ensure contiguous coverage from 0 to 30
        self.assertEqual(ranges[0]["start"], 0.0)
        self.assertEqual(ranges[-1]["end"], 30.0)
        for i in range(len(ranges) - 1):
            self.assertEqual(ranges[i]["end"], ranges[i + 1]["start"])


if __name__ == "__main__":
    unittest.main()


