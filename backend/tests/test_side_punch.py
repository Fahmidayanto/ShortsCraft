import ast
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pipeline.layout_ranges as layout_ranges
import pipeline.punch_in as punch_in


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

    def test_layout_ranges_resolves_canonical_sidecar_for_derived_clips(self):
        import tempfile
        with tempfile.TemporaryDirectory() as td:
            base_clip = Path(td) / "job_clip_1.mp4"
            sidecar = Path(td) / "job_clip_1.mp4.layout.json"
            sidecar.write_text('{"ranges": [{"start": 0.5, "end": 2.5, "layout": "side_punch_right"}]}', encoding="utf-8")

            # Derived hooked clip
            hooked_clip = Path(td) / "hooked_123456_job_clip_1.mp4"
            self.assertEqual(layout_ranges.read(str(hooked_clip)),
                             [{"start": 0.5, "end": 2.5, "layout": "side_punch_right"}])
            self.assertEqual(layout_ranges.side_punch_zones(layout_ranges.read(str(hooked_clip))),
                             [(0.5, 2.5, "right")])

            # Subtitled from hooked
            subtitled_clip = Path(td) / "subtitled_9999_hooked_123456_job_clip_1.mp4"
            self.assertEqual(layout_ranges.read(str(subtitled_clip)),
                             [{"start": 0.5, "end": 2.5, "layout": "side_punch_right"}])

    def test_limit_punch_times_limits_greater_than_four_beats_to_evenly_spaced(self):
        beats = [1.0, 3.0, 5.0, 7.0, 9.0, 11.0, 13.0]
        limited = punch_in.limit_punch_times(beats, max_count=4)
        self.assertEqual(len(limited), 4)
        self.assertEqual(limited, [1.0, 5.0, 9.0, 13.0])

        ten_beats = [float(i) for i in range(10)]
        limited_default = punch_in.limit_punch_times(ten_beats)
        self.assertEqual(len(limited_default), 4)
        self.assertEqual(limited_default, [0.0, 3.0, 6.0, 9.0])

    def test_limit_punch_times_leaves_sub_or_equal_four_beats_untouched(self):
        self.assertEqual(punch_in.limit_punch_times([]), [])
        self.assertEqual(punch_in.limit_punch_times([2.5]), [2.5])
        three_beats = [1.0, 5.0, 10.0]
        self.assertEqual(punch_in.limit_punch_times(three_beats), three_beats)
        four_beats = [1.0, 5.0, 10.0, 15.0]
        self.assertEqual(punch_in.limit_punch_times(four_beats), four_beats)

    def test_emphasis_times_caps_candidate_beats_to_max_punch_count(self):
        envelope = [0.0] * 200
        for idx in range(0, 80, 10):
            envelope[idx] = 1.0
        with patch("active_speaker.audio_envelope", return_value=envelope):
            with patch.object(punch_in, "MAX_PUNCH_COUNT", 4):
                result = punch_in.emphasis_times("video.mp4", 40, window=0.2, min_gap=1.0, prominence=0.5)
                self.assertEqual(len(result), 4)
                self.assertEqual(result, [0.0, 4.0, 10.0, 14.0])

    def test_api_layout_combinations(self):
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
        fn = namespace["layout_env"]

        # String single
        self.assertEqual(fn("side_punch"), {"SIDE_PUNCH": "1", "PUNCH_IN": "1"})

        # Split + side_punch flag
        self.assertEqual(fn("split", side_punch=True),
                         {"SPLIT_LAYOUT": "1", "SPEAKER_SIGNAL": "1", "SIDE_PUNCH": "1", "PUNCH_IN": "1"})

        # Speaker + side_punch flag
        self.assertEqual(fn("speaker", side_punch=True),
                         {"AUTO_LAYOUT": "0", "SIDE_PUNCH": "1", "PUNCH_IN": "1"})

        # Comma-separated string
        self.assertEqual(fn("split,side_punch"),
                         {"SPLIT_LAYOUT": "1", "SPEAKER_SIGNAL": "1", "SIDE_PUNCH": "1", "PUNCH_IN": "1"})

        # JSON array string
        self.assertEqual(fn('["split", "side_punch"]'),
                         {"SPLIT_LAYOUT": "1", "SPEAKER_SIGNAL": "1", "SIDE_PUNCH": "1", "PUNCH_IN": "1"})

        # side_punch as "1" or "true"
        self.assertEqual(fn(None, side_punch="true"), {"SIDE_PUNCH": "1", "PUNCH_IN": "1"})
        self.assertEqual(fn([], side_punch="1"), {"SIDE_PUNCH": "1", "PUNCH_IN": "1"})

    def test_layout_ranges_normalise_supports_2tuples_and_dicts(self):
        self.assertEqual(layout_ranges.normalise([(0.5, 3.0)]),
                         [{"start": 0.5, "end": 3.0, "layout": ""}])
        self.assertEqual(layout_ranges.normalise([{"start": 0.5, "end": 3.0, "layout": "split"}]),
                         [{"start": 0.5, "end": 3.0, "layout": "split"}])

    def test_generate_ass_side_punch_positions(self):
        from subtitles import generate_ass
        import tempfile
        transcript_data = {
            "segments": [{
                "words": [
                    {"word": " halo", "start": 0.5, "end": 1.0},
                    {"word": " dunia", "start": 1.5, "end": 2.0},
                    {"word": " tengah", "start": 2.5, "end": 3.0},
                    {"word": " biasa", "start": 3.5, "end": 4.0},
                ]
            }]
        }
        with tempfile.TemporaryDirectory() as td:
            out_file = Path(td) / "test.ass"
            ok = generate_ass(
                transcript_data, 0, 5.0, out_file,
                split_ranges=[(2.0, 3.2)],
                side_punch_ranges=[(0.0, 1.2, "left"), (1.2, 2.0, "right")]
            )
            self.assertTrue(ok)
            content = out_file.read_text(encoding="utf-8-sig")
            lines = [line for line in content.splitlines() if line.startswith("Dialogue:")]
            self.assertIn("{\\an4}", lines[0])
            self.assertIn("{\\an6}", lines[1])
            self.assertIn("{\\an5}", lines[2])
            self.assertNotIn("{\\an", lines[3])

    def test_split_punch_subsegments_covers_scene_contiguously_with_alternating_sides(self):
        import pipeline.reframe_v2 as reframe_v2
        # 30fps, scene 0..600 (20s), beats at 2.0s (frame 60..123) and 10.0s (frame 300..363)
        subs = reframe_v2.split_punch_subsegments(
            0, 600, 30.0, [2.0, 10.0], zoom_peak=1.35,
            side_enabled=True, side_subject_x=0.18,
        )
        self.assertEqual(subs, [
            (0, 60, 1.0, 0.5),
            (60, 123, 1.35, 0.18),
            (123, 300, 1.0, 0.5),
            (300, 363, 1.35, 0.82),
            (363, 600, 1.0, 0.5),
        ])
        # Exact frame coverage with zero gaps or overlaps
        self.assertEqual(subs[0][0], 0)
        self.assertEqual(subs[-1][1], 600)
        for a, b in zip(subs, subs[1:]):
            self.assertEqual(a[1], b[0])

    def test_split_punch_subsegments_snaps_tiny_edge_slivers(self):
        import pipeline.reframe_v2 as reframe_v2
        # Beat starting 1 frame after scene start should snap to start_f (no 1-frame segment)
        subs = reframe_v2.split_punch_subsegments(
            0, 120, 30.0, [0.03], zoom_peak=1.35, side_enabled=False,
        )
        self.assertEqual(subs[0][0], 0)
        self.assertEqual(subs[0][2], 1.35)
        self.assertEqual(subs[-1][1], 120)
        for s, e, _z, _x in subs:
            self.assertGreaterEqual(e - s, 2)

    def test_dedupe_sendcmd_xy_lines_never_emits_width_or_height(self):
        import pipeline.reframe_v2 as reframe_v2
        boxes = [
            (448, 800, 100, 140),
            (448, 800, 100, 140),
            (448, 800, 110, 140),
            (448, 800, 110, 142),
        ]
        lines = reframe_v2.dedupe_sendcmd_xy_lines(boxes, 30.0)
        joined = "\n".join(lines)
        self.assertNotIn(" w ", joined)
        self.assertNotIn(" h ", joined)
        self.assertEqual(lines, [
            "0.0000 crop@c x 100;",
            "0.0000 crop@c y 140;",
            "0.0667 crop@c x 110;",
            "0.1000 crop@c y 142;",
        ])

    def test_use_static_punch_segments_platform_and_env_override(self):
        import os
        import pipeline.reframe_v2 as reframe_v2
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("PUNCH_IN_JUMP_CUT", None)
            with patch.object(reframe_v2.sys, "platform", "linux"):
                self.assertTrue(reframe_v2.use_static_punch_segments())
            with patch.object(reframe_v2.sys, "platform", "win32"):
                self.assertFalse(reframe_v2.use_static_punch_segments())
        with patch.dict(os.environ, {"PUNCH_IN_JUMP_CUT": "1"}):
            with patch.object(reframe_v2.sys, "platform", "win32"):
                self.assertTrue(reframe_v2.use_static_punch_segments())
        with patch.dict(os.environ, {"PUNCH_IN_JUMP_CUT": "0"}):
            with patch.object(reframe_v2.sys, "platform", "linux"):
                self.assertFalse(reframe_v2.use_static_punch_segments())


if __name__ == "__main__":
    unittest.main()

