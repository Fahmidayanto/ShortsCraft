"""Tests for depth segmentation and behind-subject ASS generation."""

import os
import tempfile
import unittest
from pipeline.depth_segmentation import generate_behind_subject_ass, format_ass_time


class TestDepthSegmentation(unittest.TestCase):

    def test_format_ass_time(self):
        self.assertEqual(format_ass_time(0.0), "0:00:00.00")
        self.assertEqual(format_ass_time(65.42), "0:01:05.42")
        self.assertEqual(format_ass_time(3661.05), "1:01:01.05")

    def test_generate_behind_subject_ass(self):
        phrases = [
            {"start": 0.5, "end": 2.0, "text": "Stop Wasting Time", "is_hero": True},
            {"start": 2.1, "end": 4.0, "text": "Start Building Today", "is_hero": False},
        ]
        with tempfile.NamedTemporaryFile(suffix=".ass", delete=False) as tf:
            temp_path = tf.name

        try:
            ok = generate_behind_subject_ass(phrases, temp_path, width=1080, height=1920)
            self.assertTrue(ok)
            self.assertTrue(os.path.exists(temp_path))
            with open(temp_path, "r", encoding="utf-8-sig") as f:
                content = f.read()
            self.assertIn("Style: GiantBehind", content)
            self.assertIn("Style: GiantWhite", content)
            self.assertIn("STOP WASTING TIME", content)
            self.assertIn("START BUILDING TODAY", content)
            self.assertIn("\\pos(540,556)", content)
        finally:
            if os.path.exists(temp_path):
                os.remove(temp_path)


if __name__ == "__main__":
    unittest.main()

