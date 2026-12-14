import ast
import asyncio
import json
import os
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock, patch

from PIL import ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pipeline.dynamic_captions import build_dynamic_plan, write_dynamic_ass
from engine.subtitles import generate_ass, get_caption_style


def transcript():
    phrases = ["Subtitle jadi menarik.", "Kata penting menonjol.",
               "Variasi bikin berbeda.", "Views naik 300%.", "Tetap mudah dibaca."]
    words = []
    for index, phrase in enumerate(phrases):
        for i, text in enumerate(phrase.split()):
            words.append({"word": " " + text, "start": index * 1.8 + i * .42,
                          "end": index * 1.8 + (i + 1) * .42})
    return {"segments": [{"words": words}]}


class DynamicCaptionsTest(unittest.TestCase):
    def test_layout_uses_real_glyph_widths_instead_of_character_count(self):
        source = {"segments": [{"words": [
            {"word": " terhadap", "start": 0, "end": .3},
            {"word": " rasa", "start": .3, "end": .6},
            {"word": " sakit", "start": .6, "end": .9},
            {"word": " itu", "start": .9, "end": 1.2},
        ]}]}
        plan = build_dynamic_plan(source, 0, 2, font_name="Impact")
        words = plan["phrases"][0]["words"]
        font_path = Path(__file__).resolve().parents[1] / "fonts" / "Anton-Regular.ttf"

        for word in words:
            font = ImageFont.truetype(font_path, round(word["fontSize"]))
            expected_width = font.getlength(word["text"])
            self.assertAlmostEqual(word["width"], expected_width, delta=2)

    def test_varied_deterministic_layout_and_lossless_word_timing(self):
        source = transcript()
        before = json.dumps(source)
        plan = build_dynamic_plan(source, 0, 10)
        self.assertEqual(plan, build_dynamic_plan(source, 0, 10))
        self.assertEqual(before, json.dumps(source))
        self.assertEqual([p["variant"] for p in plan["phrases"]],
                         ["stack", "scribble", "tilt", "badge", "underline"])
        output = [w for p in plan["phrases"] for w in p["words"]]
        for original, word in zip(source["segments"][0]["words"], output, strict=True):
            self.assertEqual(original["word"].strip(), word["text"])
            self.assertEqual(round(original["start"] * 1000), word["startMs"])
        number = next(w for w in output if "300" in w["text"])
        self.assertEqual(number["decoration"], "badge")
        self.assertTrue(number["emphasis"])
        scribble = next(p for p in plan["phrases"] if p["variant"] == "scribble")
        self.assertEqual(sum(w["decoration"] == "scribble" for w in scribble["words"]), 1)

    def test_bounds_all_aspects_sizes_and_split_seam(self):
        for width, height in [(1080, 1920), (1920, 1080), (1080, 1080), (432, 848)]:
            for size in (20, 44, 64):
                for alignment in ("top", "middle", "bottom"):
                    plan = build_dynamic_plan(transcript(), 0, 10, width=width, height=height,
                                              fontsize=size, alignment=alignment, split_ranges=[(1.8, 3.5)])
                    for phrase in plan["phrases"]:
                        for word in phrase["words"]:
                            self.assertGreaterEqual(word["x"] - word["width"] / 2, width * .05)
                            self.assertLessEqual(word["x"] + word["width"] / 2, width * .93)
                            self.assertGreater(word["y"] - word["fontSize"], 0)
                            self.assertLess(word["y"] + word["fontSize"], height * .9)
                            if phrase["variant"] == "seam":
                                self.assertEqual(word["y"], height * .5)
                                self.assertEqual(word["decoration"], "none")

    def test_side_punch_uses_open_right_caption_zone(self):
        plan = build_dynamic_plan(
            transcript(), 0, 10, width=432, height=848,
            side_punch_ranges=[(0, 1.5)])
        side = plan["phrases"][0]
        self.assertEqual(side["variant"], "side")
        self.assertTrue(side["words"])
        for word in side["words"]:
            self.assertGreaterEqual(word["x"] - word["width"] / 2, 432 * .5)
            self.assertLessEqual(word["x"] + word["width"] / 2, 432 * .96)
            self.assertGreaterEqual(word["y"], 848 * .18)
            self.assertLessEqual(word["y"], 848 * .42)
        self.assertNotEqual(plan["phrases"][1]["variant"], "side")

    def test_side_punch_places_captions_in_alternating_zones(self):
        plan = build_dynamic_plan(
            transcript(), 0, 10, width=432, height=848,
            side_punch_ranges=[(0, 1.5, "right"), (1.8, 3.5, "left")])
        right, left = plan["phrases"][:2]
        self.assertEqual(right["captionSide"], "right")
        self.assertEqual(left["captionSide"], "left")
        for word in right["words"]:
            self.assertGreaterEqual(word["x"] - word["width"] / 2, 432 * .5)
        for word in left["words"]:
            self.assertLessEqual(word["x"] + word["width"] / 2, 432 * .5)

    def test_multi_style_uses_continuous_short_animated_phrases(self):
        plan = build_dynamic_plan(
            transcript(), 0, 10, width=1080, height=1920,
            style_mode="multi_style",
            side_punch_ranges=[(0, 1.5, "right"), (3.5, 5.5, "left")])
        self.assertEqual(len(plan["phrases"]), 5)
        self.assertEqual([p["variant"] for p in plan["phrases"]],
                         ["beast", "extrude_3d", "comic", "wipe", "arc"])
        self.assertEqual([p["captionSide"] for p in plan["phrases"]],
                         ["right", None, "left", "left", None])
        self.assertTrue(all(1 <= len(p["words"]) <= 3 for p in plan["phrases"]))
        self.assertTrue(all(w["layer"] == 2 for p in plan["phrases"] for w in p["words"]))

        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder) / "multi.ass"
            self.assertTrue(write_dynamic_ass(plan, target))
            output = target.read_text(encoding="utf-8-sig")
            self.assertIn("Dialogue: 2", output)

    def test_multi_style_without_side_ranges_centers_at_lower_third(self):
        plan = build_dynamic_plan(
            transcript(), 0, 10, width=1080, height=1920,
            style_mode="multi_style",
            side_punch_ranges=None)
        self.assertTrue(all(p["captionSide"] is None for p in plan["phrases"]))
        for phrase in plan["phrases"]:
            for word in phrase["words"]:
                # Centered horizontally around 540 (width=1080)
                self.assertGreaterEqual(word["x"], 1080 * 0.15)
                self.assertLessEqual(word["x"], 1080 * 0.85)
                # Lower-third: clear of face and chest (y >= 1920 * 0.70)
                self.assertGreaterEqual(word["y"], 1920 * 0.70)
                self.assertLess(word["y"] + word["fontSize"], 1920 * 0.90)

    def test_caption_box_clears_the_cue_band_not_only_its_middle(self):
        cue = {"id": "cue_1", "template": "checklist_steps", "mode": "cutaway",
               "start_offset": 0.0, "duration": 8.0, "theme": "warm_light", "data": {}}
        plan = build_dynamic_plan(transcript(), 0, 10, width=1080, height=1920,
                                  alignment="bottom", motion_cues=[cue])
        for phrase in plan["phrases"]:
            top = min(word["y"] - word["fontSize"] / 2.0 for word in phrase["words"])
            bottom = max(word["y"] + word["fontSize"] / 2.0 for word in phrase["words"])
            # The whole text box stays inside the subtitle band, so a two line
            # caption never reaches up into the cue.
            self.assertGreaterEqual(top, 1920 * 0.70)
            self.assertLessEqual(bottom, 1920 * 0.84)

    @patch("dynamic_captions._evaluate_body_collision")
    def test_dynamic_plan_avoids_body_collision(self, mock_collision):
        mock_collision.return_value = (None, 540.0, 1580.0)
        with tempfile.NamedTemporaryFile(suffix=".mp4") as tmp:
            with patch("cv2.VideoCapture"):
                plan = build_dynamic_plan(
                    transcript(), 0, 10, width=1080, height=1920,
                    side_punch_ranges=[[0, 5, "right"]],
                    style_mode="multi_style",
                    video_path=tmp.name)
                phrase0 = plan["phrases"][0]
                self.assertIsNone(phrase0["captionSide"])
                for word in phrase0["words"]:
                    self.assertAlmostEqual(word["y"], 1580.0, delta=120)
                    self.assertGreaterEqual(word["x"], 1080 * 0.10)
                    self.assertLessEqual(word["x"], 1080 * 0.90)

    def test_clipping_silence_and_override_escaping(self):
        data = {"segments": [{"words": [
            {"word": " before", "start": -1, "end": .1},
            {"word": " {\\pos(1,1)}", "start": .15, "end": .4},
            {"word": " after", "start": 4, "end": 7}]}]}
        plan = build_dynamic_plan(data, 0, 5)
        self.assertEqual(plan["phrases"][0]["startMs"], 0)
        self.assertEqual(plan["phrases"][-1]["endMs"], 5000)
        self.assertLess(plan["phrases"][0]["endMs"], 1000)
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder) / "test.ass"
            self.assertTrue(write_dynamic_ass(plan, target))
            text = target.read_text(encoding="utf-8-sig")
            self.assertNotIn("{\\pos(1,1)}", text)
            self.assertIn("(/pos(1,1))", text)
            self.assertIn("\\alpha&H70&", text)
            self.assertIn("\\3a&H70&", text)
            self.assertIn("\\p1", text)
            self.assertFalse(write_dynamic_ass(build_dynamic_plan({}, 0, 1), target))

    def test_auto_and_manual_export_use_same_plan_legacy_preserved(self):
        self.assertEqual(get_caption_style("kinetic")["effect"], "dynamic")
        source = transcript()
        with tempfile.TemporaryDirectory() as folder:
            generated, planned = Path(folder) / "generated.ass", Path(folder) / "planned.ass"
            options = dict(fontsize=44, font_name="Arial", font_color="#FFFFFF",
                           highlight_color="#F8FF62", border_color="#000000", border_width=2)
            self.assertTrue(generate_ass(source, 0, 10, generated, effect="dynamic", **options))
            self.assertTrue(write_dynamic_ass(build_dynamic_plan(source, 0, 10, **options), planned))
            self.assertEqual(generated.read_bytes(), planned.read_bytes())
            self.assertTrue(generate_ass(source, 0, 10, generated, effect="pop"))
            self.assertIn("\\fscx90", generated.read_text(encoding="utf-8-sig"))
            self.assertNotIn("\\move(", generated.read_text(encoding="utf-8-sig"))

    def test_harmonious_split_and_side_punch_coexistence(self):
        source = transcript()
        plan = build_dynamic_plan(
            source, 0, 10, width=1080, height=1920,
            split_ranges=[(0.0, 3.6)],
            side_punch_ranges=[(3.6, 9.0, "right")]
        )
        seam_phrase = plan["phrases"][0]
        self.assertEqual(seam_phrase["variant"], "seam")
        self.assertIsNone(seam_phrase["captionSide"])
        for word in seam_phrase["words"]:
            self.assertEqual(word["y"], 1920 * 0.5)
            self.assertEqual(word["decoration"], "none")

        side_phrase = plan["phrases"][2]
        self.assertEqual(side_phrase["variant"], "side")
        self.assertEqual(side_phrase["captionSide"], "right")
        for word in side_phrase["words"]:
            self.assertGreaterEqual(word["x"] - word["width"] / 2, 1080 * 0.5)

    @patch("dynamic_captions._evaluate_body_collision")
    def test_harmonious_split_preserves_seam_even_with_body_collision_detected(self, mock_collision):
        mock_collision.return_value = (None, 540.0, 1580.0, 800.0)
        source = transcript()
        with tempfile.NamedTemporaryFile(suffix=".mp4") as tmp:
            with patch("cv2.VideoCapture"):
                plan = build_dynamic_plan(
                    source, 0, 10, width=1080, height=1920,
                    split_ranges=[(0.0, 3.6)],
                    side_punch_ranges=[(3.6, 9.0, "right")],
                    video_path=tmp.name
                )
                seam_phrase = plan["phrases"][0]
                self.assertEqual(seam_phrase["variant"], "seam")
                for word in seam_phrase["words"]:
                    self.assertEqual(word["y"], 1920 * 0.5)

    def test_split_and_side_punch_ranges_with_dict_format(self):
        source = transcript()
        plan = build_dynamic_plan(
            source, 0, 10, width=1080, height=1920,
            split_ranges=[{"start": 0.0, "end": 3.6, "layout": "split"}],
            side_punch_ranges=[{"start": 3.6, "end": 9.0, "layout": "side_punch_right"}]
        )
        self.assertEqual(plan["phrases"][0]["variant"], "seam")
        self.assertEqual(plan["phrases"][2]["captionSide"], "right")


class DynamicPreviewRouteTest(unittest.IsolatedAsyncioTestCase):
    async def test_owner_check_then_same_plan_as_export(self):
        # Follow the repository route-test convention: no ML/server boot needed.
        import glob
        tree = ast.parse((Path(__file__).resolve().parents[1] / "app.py").read_text(encoding="utf-8"))
        names = {"_subtitle_preview_transcript", "preview_dynamic_subtitles", "get_clip_transcript"}
        nodes = [n for n in tree.body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) and n.name in names]
        for node in nodes:
            node.decorator_list = []
            for arg in node.args.args:
                arg.annotation = None
        class HTTPError(Exception):
            def __init__(self, status_code, detail):
                self.status_code = status_code
                super().__init__(detail)
        owner = AsyncMock(side_effect=PermissionError("not owner"))
        ns = dict(_ensure_job_files=AsyncMock(), _assert_job_owner=owner,
                  jobs={"job": {}}, HTTPException=HTTPError, os=os, json=json,
                  glob=glob, asyncio=asyncio, _strip_burned_captions=lambda _d, f: f)
        import pipeline.layout_ranges as layout_ranges
        ns["layout_ranges"] = layout_ranges
        exec(compile(ast.Module(body=nodes, type_ignores=[]), "app.py", "exec"), ns)
        req = SimpleNamespace(job_id="job", clip_index=0, input_filename="clip.mp4",
                              words=[SimpleNamespace(text=w["word"].strip(), startMs=round(w["start"]*1000),
                                                     endMs=round(w["end"]*1000)) for w in transcript()["segments"][0]["words"]],
                              position="bottom", font_size=44, font_name="Arial", font_color="#FFFFFF",
                              highlight_color="#F8FF62", border_color="#161320", border_width=2,
                              uppercase=False, bg_color="#000000", bg_opacity=0)
        with self.assertRaises(PermissionError):
            await ns["preview_dynamic_subtitles"](req, object())
        with tempfile.TemporaryDirectory() as folder:
            ns["OUTPUT_DIR"] = folder
            job = Path(folder) / "job"
            job.mkdir()
            (job / "clip.mp4").touch()
            (job / "test_metadata.json").write_text(json.dumps({"shorts": [{"video_url": "clip.mp4", "start": 0, "end": 10}]}))
            owner.side_effect = None
            with patch("dynamic_captions.video_canvas", return_value=(1080, 1920)):
                result = await ns["preview_dynamic_subtitles"](req, object())
            self.assertEqual(result, build_dynamic_plan(transcript(), 0, 10))
            dirty = {"segments": [{"words": [
                {"word": " YouTube", "start": -1, "end": .3},
                {"word": "-nya", "start": .3, "end": .5},
                {"word": " kosong", "start": .5, "end": .5},
                {"word": " akhir", "start": 9, "end": 11}]}]}
            (job / "test_metadata.json").write_text(json.dumps({"transcript": dirty,
                "shorts": [{"video_url": "clip.mp4", "start": 0, "end": 10}]}))
            captions = await ns["get_clip_transcript"]("job", 0, object())
            self.assertEqual(captions["captions"], [
                {"text": "YouTube-nya", "startMs": 0, "endMs": 500},
                {"text": "akhir", "startMs": 9000, "endMs": 10000}])
            req.clip_index = -1
            with self.assertRaises(HTTPError) as error:
                await ns["preview_dynamic_subtitles"](req, object())
            self.assertEqual(error.exception.status_code, 404)


if __name__ == "__main__":
    unittest.main()
