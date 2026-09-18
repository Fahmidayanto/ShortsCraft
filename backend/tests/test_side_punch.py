import ast
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import layout_ranges
import punch_in


class SidePunchTest(unittest.TestCase):
    def test_api_layout_enables_side_mode_and_regular_punch(self):
        app_path = Path(__file__).resolve().parents[1] / "app.py"
        tree = ast.parse(app_path.read_text(encoding="utf-8"))
        wanted = {"LAYOUT_ENV", "LAYOUT_IMPLIES"}
        assignments = [node for node in tree.body if isinstance(node, ast.Assign)
                       and any(isinstance(target, ast.Name) and target.id in wanted
                               for target in node.targets)]
        function = next(node for node in tree.body
                        if isinstance(node, ast.FunctionDef) and node.name == "layout_env")
        namespace = {}
        exec(compile(ast.Module(body=[*assignments, function], type_ignores=[]),
                     "app.py", "exec"), namespace)
        self.assertEqual(namespace["layout_env"](["side_punch"]),
                         {"SIDE_PUNCH": "1", "PUNCH_IN": "1"})

    def test_max_zoom_places_tracked_subject_at_requested_x(self):
        crop_w, crop_h = 608, 1080
        base_x = 656
        boxes = punch_in.crop_boxes(
            [base_x, base_x], [1.0, 1.28], crop_w, crop_h, 1920, 1080,
            subject_x=.32, max_zoom=1.28)
        resting, punched = boxes
        subject_center = base_x + crop_w / 2
        self.assertAlmostEqual((subject_center - resting[2]) / resting[0], .5, places=2)
        self.assertAlmostEqual((subject_center - punched[2]) / punched[0], .32, places=2)

    def test_active_ranges_merge_and_layout_helper_filters(self):
        ranges = punch_in.active_ranges([.5, 1.0, 5.0], 6.0, span=2.0)
        self.assertEqual(ranges, [(.5, 3.0), (5.0, 6.0)])
        recorded = [
            {"start": 0, "end": 6, "layout": "track"},
            {"start": .5, "end": 3, "layout": "side_punch"},
        ]
        self.assertEqual(layout_ranges.side_punch_ranges(recorded), [(0.5, 3.0)])

    def test_side_punch_alternates_subject_and_caption_sides(self):
        subject_xs = punch_in.alternating_subject_xs(
            240, 30, [0.5, 5.0], left=.32, right=.68)
        self.assertEqual(subject_xs[30], .32)
        self.assertEqual(subject_xs[180], .68)

        ranges = punch_in.alternating_active_ranges(
            [0.5, 5.0], 8.0, span=2.0)
        self.assertEqual(ranges, [(.5, 2.5, "right"), (5.0, 7.0, "left")])

        recorded = [
            {"start": .5, "end": 2.5, "layout": "side_punch_right"},
            {"start": 5.0, "end": 7.0, "layout": "side_punch_left"},
            {"start": 7.0, "end": 8.0, "layout": "side_punch"},
        ]
        self.assertEqual(layout_ranges.side_punch_zones(recorded), [
            (.5, 2.5, "right"),
            (5.0, 7.0, "left"),
            (7.0, 8.0, "right"),
        ])

    def test_side_mode_uses_more_frequent_beats_than_regular_punch(self):
        envelope = [0.0] * 76
        envelope[0] = 1.0
        for index in (25, 35, 70):
            envelope[index] = .5
        with patch("active_speaker.audio_envelope", return_value=envelope):
            with patch.object(punch_in, "SIDE_ENABLED", True):
                self.assertEqual(
                    punch_in.emphasis_times("video.mp4", 16, window=.2),
                    [0.0, 7.0, 14.0])
            with patch.object(punch_in, "SIDE_ENABLED", False):
                self.assertEqual(
                    punch_in.emphasis_times("video.mp4", 16, window=.2),
                    [0.0])

    def test_semantic_punchlines_snap_to_nearby_audio_peaks(self):
        envelope = [0.0] * 80
        envelope[27] = 1.0
        envelope[60] = .8
        with patch("active_speaker.audio_envelope", return_value=envelope):
            self.assertEqual(
                punch_in.resolve_emphasis_times(
                    "video.mp4", 16, [5.1, 12.2], window=.2),
                ([5.4, 12.0], "semantic"),
            )

    def test_audio_beats_are_fallback_when_semantic_times_are_missing(self):
        with patch.object(punch_in, "emphasis_times", return_value=[1.0, 8.0]):
            self.assertEqual(
                punch_in.resolve_emphasis_times("video.mp4", 16, []),
                ([1.0, 8.0], "audio"),
            )


if __name__ == "__main__":
    unittest.main()
