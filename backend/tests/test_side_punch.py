import ast
from pathlib import Path
import sys
import unittest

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


if __name__ == "__main__":
    unittest.main()
