"""Contract tests for the Explainer Studio router and runner helpers."""

import asyncio
import json
import os
import sys
import tempfile
import unittest
from unittest.mock import patch

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from fastapi import HTTPException

from routers import explainer as router
from services import explainer_runner


class ExplainerCatalogTests(unittest.TestCase):
    def test_catalog_loads_132_styles_with_six_categories(self):
        catalog = explainer_runner.load_catalog()
        self.assertEqual(int(catalog.get("total") or 0), 132)
        self.assertEqual(len(catalog.get("styles") or []), 132)
        self.assertEqual(
            sorted(catalog.get("categories") or []),
            sorted(["3D Cinema", "Editorial / Vox", "Finance & Data", "Map & History", "Science & Math", "Tech & Dev"]),
        )

    def test_styles_filter_by_query_and_category(self):
        all_styles = asyncio.run(router.explainer_styles(category="", q="", engine=""))
        self.assertEqual(all_styles["total"], 132)

        found = asyncio.run(router.explainer_styles(category="", q="vox-halftone", engine=""))
        self.assertEqual(found["total"], 1)
        self.assertEqual(found["styles"][0]["id"], "vox-halftone")

        by_cat = asyncio.run(router.explainer_styles(category="Science & Math", q="", engine=""))
        self.assertGreater(by_cat["total"], 0)
        self.assertTrue(all(s["category"] == "Science & Math" for s in by_cat["styles"]))


class ExplainerHealthTests(unittest.TestCase):
    def test_health_reports_engine_presence(self):
        with patch.object(explainer_runner, "engine_health", return_value={
            "ready": True, "node_ok": True, "playwright_ok": True, "three_ok": True,
            "styles_count": 132, "chrome_path": "/usr/bin/chromium",
        }):
            res = asyncio.run(router.explainer_health())
        self.assertTrue(res["ready"])
        self.assertEqual(res["styles_count"], 132)


class ExplainerScriptAndJobTests(unittest.TestCase):
    def test_script_endpoint_falls_back_offline_and_builds_scenes(self):
        with patch.object(explainer_runner, "_llm_scenes", return_value=None):
            res = asyncio.run(router.explainer_script(router.ScriptRequest(
                topic="Why the sky is blue",
                style_id="vox-halftone",
                aspect="9:16",
                duration_sec=30,
                language="en",
            )))
        self.assertTrue(res["title"])
        self.assertGreaterEqual(len(res["scenes"]), 2)
        self.assertTrue(all("voiceover" in s for s in res["scenes"]))

    def test_script_rejects_unknown_style_and_empty_topic(self):
        with self.assertRaises(HTTPException) as bad_style:
            asyncio.run(router.explainer_script(router.ScriptRequest(topic="x", style_id="../etc")))
        self.assertEqual(bad_style.exception.status_code, 400)

        with self.assertRaises(HTTPException) as empty:
            asyncio.run(router.explainer_script(router.ScriptRequest(topic="   ", style_id="vox-halftone")))
        self.assertEqual(empty.exception.status_code, 400)

    def test_generate_validates_and_tracks_job_state(self):
        async def fake_run(job_id, params, state):
            state["status"] = "completed"
            state["progress"] = 100
            state["video_url"] = f"/videos/explainer_{job_id}/final.mp4"

        with patch.object(explainer_runner, "run_explainer_job", side_effect=fake_run):
            res = asyncio.run(router.explainer_generate(router.GenerateRequest(
                topic="Compound interest",
                style_id="vox-halftone",
                aspect="9:16",
                language="en",
                duration_sec=30,
                bgm_enabled=True,
            )))
        job_id = res["job_id"]
        self.assertRegex(job_id, r"^[a-zA-Z0-9_-]{8,64}$")
        self.assertEqual(res["status"], "queued")

        status = asyncio.run(router.explainer_status(job_id))
        self.assertIn(status["status"], ("queued", "running", "completed"))
        self.assertEqual(status["job_id"], job_id)

        with self.assertRaises(HTTPException) as bad:
            asyncio.run(router.explainer_generate(router.GenerateRequest(topic="x", style_id="does-not-exist")))
        self.assertEqual(bad.exception.status_code, 400)

    def test_status_and_cancel_validation(self):
        with self.assertRaises(HTTPException) as invalid:
            asyncio.run(router.explainer_status("bad id!"))
        self.assertEqual(invalid.exception.status_code, 400)

        with self.assertRaises(HTTPException) as missing:
            asyncio.run(router.explainer_status("zzzzzzzzzzzz"))
        self.assertEqual(missing.exception.status_code, 404)

        router.explainer_jobs["job_cancel_test"] = {
            "job_id": "job_cancel_test", "status": "running", "logs": [],
        }
        with patch.object(explainer_runner, "request_cancel", return_value=True):
            res = asyncio.run(router.explainer_cancel("job_cancel_test"))
        self.assertEqual(res["status"], "cancelled")


class ExplainerAgentHookTests(unittest.TestCase):
    def _setup_hook(self, tmp):
        job_id = "explainerjob1"
        out_dir = os.path.join(tmp, f"explainer_{job_id}")
        os.makedirs(out_dir, exist_ok=True)
        explainer_runner.emit_explainer_hook(job_id, out_dir, {
            "topic": "Compound interest",
            "style_id": "vox-halftone",
            "style_meta": {"id": "vox-halftone", "name": "Editorial Halftone"},
            "aspect": "9:16",
            "duration_sec": 30,
            "language": "en",
            "source_url": "",
            "reference": {},
        })
        return job_id, out_dir

    def test_latest_404_when_empty_and_200_after_emit(self):
        with tempfile.TemporaryDirectory() as tmp:
            with patch.dict(os.environ, {"OUTPUT_DIR": tmp}):
                with self.assertRaises(HTTPException) as missing:
                    asyncio.run(router.explainer_agent_hook_latest())
                self.assertEqual(missing.exception.status_code, 404)

                job_id, out_dir = self._setup_hook(tmp)
                data = asyncio.run(router.explainer_agent_hook_latest())
                self.assertEqual(data["job_id"], job_id)
                self.assertEqual(data["topic"], "Compound interest")
                self.assertEqual(data["style_id"], "vox-halftone")
                self.assertEqual(data["style_meta"]["name"], "Editorial Halftone")
                self.assertIn("required_runtime", data)
                self.assertIn("scene_quality_contract", data)
                self.assertFalse(data["claimed"])
                self.assertFalse(data["override_exists"])

    def test_claim_then_submit_writes_override_and_releases_lock(self):
        with tempfile.TemporaryDirectory() as tmp:
            with patch.dict(os.environ, {"OUTPUT_DIR": tmp}):
                job_id, out_dir = self._setup_hook(tmp)
                claim = asyncio.run(router.explainer_agent_hook_claim(job_id, router.ExplainerClaimRequest()))
                self.assertTrue(claim["ok"])
                self.assertTrue(explainer_runner.is_explainer_review_active(out_dir))

                body = router.SubmitExplainerRequest(
                    title="Agent title",
                    scenes=[router.ExplainScene(heading="H1", text="Body", voiceover="Spoken line.")],
                    source="local_agent_antigravity",
                )
                res = asyncio.run(router.explainer_agent_hook_submit(job_id, body))
                self.assertTrue(res["ok"])
                self.assertEqual(res["scene_count"], 1)
                self.assertFalse(res["has_custom_html"])
                self.assertFalse(explainer_runner.is_explainer_review_active(out_dir))

                with open(os.path.join(out_dir, "explainer_agent_override.json"), encoding="utf-8") as f:
                    saved = json.load(f)
                self.assertEqual(saved["title"], "Agent title")
                self.assertEqual(saved["scenes"][0]["heading"], "H1")

                rej = router.SubmitExplainerRequest(
                    title="Bad html",
                    scenes=[router.ExplainScene(heading="H1", text="Body")],
                    custom_scene_html="<html><body>no contract</body></html>",
                )
                bad = asyncio.run(router.explainer_agent_hook_submit(job_id, rej))
                self.assertFalse(bad["has_custom_html"])

                good_html = "<html><body><script>window.seekTo=()=>{};window.READY=true;</script></body></html>"
                good = asyncio.run(router.explainer_agent_hook_submit(job_id, router.SubmitExplainerRequest(
                    title="Good html",
                    scenes=[router.ExplainScene(heading="H1", text="Body")],
                    custom_scene_html=good_html,
                )))
                self.assertTrue(good["has_custom_html"])

    def test_submit_rejects_empty_scenes_and_bad_job_id(self):
        with tempfile.TemporaryDirectory() as tmp:
            with patch.dict(os.environ, {"OUTPUT_DIR": tmp}):
                job_id, _ = self._setup_hook(tmp)
                with self.assertRaises(HTTPException) as empty:
                    asyncio.run(router.explainer_agent_hook_submit(job_id, router.SubmitExplainerRequest(scenes=[])))
                self.assertEqual(empty.exception.status_code, 400)
                with self.assertRaises(HTTPException) as bad:
                    asyncio.run(router.explainer_agent_hook_claim("bad id!"))
                self.assertEqual(bad.exception.status_code, 400)

    def test_wait_for_override_returns_immediately_or_none_on_zero_timeout(self):
        with tempfile.TemporaryDirectory() as tmp:
            with patch.dict(os.environ, {"OUTPUT_DIR": tmp}):
                self.assertIsNone(asyncio.run(explainer_runner.wait_for_explainer_override("job_wait_test", tmp, 0)))
                explainer_runner.save_explainer_override(
                    tmp, "Ready", [{"heading": "One", "text": "Body", "voiceover": "Body."}]
                )
                override = asyncio.run(explainer_runner.wait_for_explainer_override("job_wait_test", tmp, 0))
                self.assertIsNotNone(override)
                self.assertEqual(override["title"], "Ready")

    def test_wait_for_override_waits_while_watcher_alive_without_timeout(self):
        with tempfile.TemporaryDirectory() as tmp:
            with patch.dict(os.environ, {"OUTPUT_DIR": tmp}):
                explainer_runner.touch_explainer_watcher_heartbeat("antigravity")
                self.assertTrue(explainer_runner.is_explainer_watcher_alive())

                async def _run():
                    task = asyncio.create_task(
                        explainer_runner.wait_for_explainer_override("job_alive_test", tmp, 0)
                    )
                    await asyncio.sleep(0.15)
                    self.assertFalse(task.done(), "Should stay waiting while watcher heartbeat is active")
                    explainer_runner.save_explainer_override(
                        tmp, "FromWatcher", [{"heading": "H", "text": "T", "voiceover": "T."}]
                    )
                    return await asyncio.wait_for(task, timeout=2.0)

                result = asyncio.run(_run())
                self.assertIsNotNone(result)
                self.assertEqual(result["title"], "FromWatcher")

    def test_style_sfx_events_follow_style_demo_and_scene_override(self):
        cues = explainer_runner.extract_style_sfx_cues("vox-halftone")
        self.assertIn("paper_flip", cues)
        self.assertIn("marker", cues)
        scenes = [
            {"start": 0.0, "end": 5.0},
            {"start": 5.0, "end": 10.0},
            {"start": 10.0, "end": 15.0, "sfx": "chime"},
            {"start": 15.0, "end": 20.0},
        ]
        events = explainer_runner.build_style_sfx_events(scenes, "vox-halftone")
        self.assertEqual(len(events), 3)
        self.assertEqual(events[0]["sfx"], cues[0])
        self.assertEqual(events[1]["sfx"], "chime")
        self.assertEqual(events[2]["sfx"], cues[2 % len(cues)])

    def test_scene_timeline_clips_cross_boundary_caption_cues(self):
        scenes = [
            {"heading": "S1", "voiceover": "satu dua tiga empat"},
            {"heading": "S2", "voiceover": "lima enam tujuh delapan"},
        ]
        captions = {
            "cues": [
                {"start": 0.0, "end": 4.0, "text": "satu dua tiga empat lima enam tujuh delapan"},
            ]
        }
        timed, _, cues = explainer_runner.build_scene_timeline(scenes, captions, 4.0, voice_offset=0.0)
        self.assertEqual(len(timed), 2)
        self.assertGreaterEqual(len(cues), 2)
        boundary = timed[0]["end"]
        for cue in cues:
            self.assertFalse(cue["start"] < boundary - 0.05 and cue["end"] > boundary + 0.05)

    def test_watch_hook_detects_local_explainer_hook_and_skips_overridden(self):
        from hooks import watch_hook

        with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory() as mirror:
            with patch.dict(os.environ, {"OUTPUT_DIR": tmp, "EXPLAINER_MIRROR_DIR": mirror}):
                job_id, out_dir = self._setup_hook(tmp)
                info = watch_hook.get_latest_explainer_hook_info(None)
                self.assertIsNotNone(info)
                self.assertEqual(info["job_id"], job_id)
                self.assertTrue(watch_hook.should_handle_explainer_hook(info, 0.0))

                mirror_path = watch_hook.handle_explainer_hook(info)
                self.assertTrue(os.path.isfile(mirror_path))
                self.assertTrue(explainer_runner.is_explainer_review_active(out_dir))

                after_claim = watch_hook.get_latest_explainer_hook_info(None)
                self.assertTrue(after_claim["claimed"])
                self.assertFalse(watch_hook.should_handle_explainer_hook(after_claim, 0.0))

                explainer_runner.save_explainer_override(
                    out_dir, "Done", [{"heading": "H", "text": "T", "voiceover": "T."}]
                )
                after_override = watch_hook.get_latest_explainer_hook_info(None)
                self.assertTrue(after_override["override_exists"])
                self.assertFalse(watch_hook.should_handle_explainer_hook(after_override, 0.0))

    def test_hook_submit_reports_uses_runtime_flag(self):
        with tempfile.TemporaryDirectory() as tmp:
            with patch.dict(os.environ, {"OUTPUT_DIR": tmp}):
                job_id, _ = self._setup_hook(tmp)
                plain_html = (
                    "<html><body><script>window.seekTo=()=>{};window.READY=true;</script></body></html>"
                )
                plain = asyncio.run(router.explainer_agent_hook_submit(job_id, router.SubmitExplainerRequest(
                    title="Plain",
                    scenes=[router.ExplainScene(heading="H", text="T")],
                    custom_scene_html=plain_html,
                )))
                self.assertTrue(plain["has_custom_html"])
                self.assertFalse(plain["uses_runtime"])

                runtime_html = (
                    "<html><head><script type='importmap'>{\"imports\":{\"three\":\"/node_modules/three/build/three.module.js\"}}</script></head>"
                    "<body><script type='module'>import { ExplainerStage } from '/core/runtime/stage.js';"
                    "window.seekTo=()=>{};window.READY=true;</script></body></html>"
                )
                runtime = asyncio.run(router.explainer_agent_hook_submit(job_id, router.SubmitExplainerRequest(
                    title="Runtime",
                    scenes=[router.ExplainScene(heading="H", text="T")],
                    custom_scene_html=runtime_html,
                )))
                self.assertTrue(runtime["has_custom_html"])
                self.assertTrue(runtime["uses_runtime"])

    def test_inject_custom_scene_captions_adds_contract_overlay(self):
        html = explainer_runner.inject_custom_scene_captions(
            "<html><body><script>window.seekTo=()=>{};window.READY=true;</script></body></html>",
            10.0,
            [{"start": 0.25, "end": 1.2, "text": "Hello world"}],
        )
        self.assertIn("explainer-custom-captions", html)
        self.assertIn("Hello world", html)
        self.assertIn("wrapSeek", html)
        self.assertIn("'Space Grotesk'", html)


class SceneHtmlTests(unittest.TestCase):
    def test_scene_html_carries_explainer_contract(self):
        style = explainer_runner.get_style("vox-halftone")
        html = explainer_runner.build_scene_html(
            "Test Title",
            [{"heading": "One", "text": "First beat", "voiceover": "First spoken line."}],
            style,
            "9:16",
            "en",
            15,
        )
        self.assertIn("window.EXPLAINER_META", html)
        self.assertIn("window.seekTo = seekTo", html)
        self.assertIn("window.READY = true", html)
        self.assertIn("__EXPLAINER_READCHECK__", html)
        self.assertIn("Test Title", html)
        self.assertIn("1080px", html)

    def test_injected_scene_uses_style_demo_with_payload(self):
        style = explainer_runner.get_style("vox-halftone")
        html = explainer_runner.build_injected_scene_html(
            "Why the sky is blue",
            [
                {"heading": "Light enters", "text": "Sunlight hits the atmosphere.", "voiceover": "Sunlight hits the atmosphere."},
                {"heading": "Blue scatters", "text": "Short waves scatter more.", "voiceover": "Short waves scatter more."},
            ],
            style,
            "9:16",
            "en",
            30,
        )
        # Keeps the Three.js/Canvas style demo shell instead of the generic scene.
        self.assertIn("ExplainerStage", html)
        self.assertIn("/core/runtime/stage.js", html)
        self.assertIn("<title>Why the sky is blue</title>", html)
        self.assertIn("window.__EXPLAINER_PAYLOAD_INJECTED__", html)
        self.assertIn("Why the sky is blue", html)
        self.assertIn("Light enters", html)
        self.assertIn("stage.drawText = function", html)
        self.assertIn("window.seekTo = (t)", html)

    def test_injected_scene_falls_back_to_generic_when_demo_missing(self):
        html = explainer_runner.build_injected_scene_html(
            "Fallback title",
            [{"heading": "One", "text": "Beat", "voiceover": "Beat."}],
            {"id": "does-not-exist", "palette": ["#111", "#fff", "#000"]},
            "9:16",
            "en",
            15,
        )
        self.assertIn("window.EXPLAINER_META", html)
        self.assertIn("Fallback title", html)

    def test_scene_timeline_syncs_to_audio_and_captions(self):
        scenes = [
            {"heading": "One", "text": "a b", "voiceover": "alpha beta"},
            {"heading": "Two", "text": "c d", "voiceover": "gamma delta"},
            {"heading": "Three", "text": "e f", "voiceover": "epsilon zeta"},
        ]
        captions = {
            "duration": 4.0,
            "words": [
                {"word": "alpha", "start": 0.0, "end": 0.4},
                {"word": "beta", "start": 0.5, "end": 0.9},
                {"word": "gamma", "start": 1.2, "end": 1.6},
                {"word": "delta", "start": 1.7, "end": 2.1},
                {"word": "epsilon", "start": 2.5, "end": 2.9},
                {"word": "zeta", "start": 3.1, "end": 3.6},
            ],
            "cues": [
                {"start": 0.0, "end": 0.9, "text": "alpha beta"},
                {"start": 1.2, "end": 2.1, "text": "gamma delta"},
            ],
        }
        timed, video_duration, caption_list = explainer_runner.build_scene_timeline(scenes, captions, 4.0)
        self.assertEqual(timed[0]["start"], 0.0)
        self.assertGreater(timed[1]["start"], 1.0)
        self.assertGreater(timed[2]["start"], 2.0)
        self.assertGreaterEqual(timed[-1]["end"], 4.0)
        self.assertAlmostEqual(video_duration, 0.25 + 4.0 + 0.7, places=2)
        self.assertEqual(len(caption_list), 2)
        # caption timestamps are shifted by the voice offset used by mix_master
        self.assertAlmostEqual(caption_list[0]["start"], 0.25, places=2)

    def test_reference_url_is_resolved_through_repo_ingest(self):
        from types import SimpleNamespace

        fake_proc = SimpleNamespace(
            returncode=0,
            stdout='{"fullName":"acme/demo","tagline":"Demo lib","language":"JavaScript"}\n',
            stderr="",
        )
        fake_resp = SimpleNamespace(
            status_code=200,
            text="<html><body><h1>Reference title</h1><p>Useful body content here.</p></body></html>",
        )
        with patch.object(explainer_runner.subprocess, "run", return_value=fake_proc) as run_mock, \
                patch.object(explainer_runner.httpx, "get", return_value=fake_resp):
            ref = explainer_runner.resolve_reference_url("https://github.com/acme/demo")
        self.assertEqual(ref["ingest"]["fullName"], "acme/demo")
        self.assertIn("Useful body content here.", ref["excerpt"])
        cmd = run_mock.call_args[0][0]
        self.assertEqual(cmd[0], "node")
        self.assertIn("repo-ingest.mjs", " ".join(cmd))

    def test_generate_script_passes_reference_to_llm(self):
        with patch.object(explainer_runner, "resolve_reference_url", return_value={
            "url": "https://example.com/a", "ingest": {"name": "Site"}, "excerpt": "Page excerpt text",
        }) as ref_mock, patch.object(explainer_runner, "_llm_scenes", return_value={
            "title": "Ref title", "scenes": [{"heading": "H", "text": "T", "voiceover": "T."}],
        }) as llm_mock:
            result = explainer_runner.generate_script(
                "Topic", "vox-halftone", "9:16", 30, "en", "https://example.com/a"
            )
        ref_mock.assert_called_once_with("https://example.com/a")
        self.assertEqual(llm_mock.call_args.kwargs["reference"]["ingest"]["name"], "Site")
        self.assertEqual(result["reference"]["url"], "https://example.com/a")

    def test_injected_scene_carries_timed_scenes_and_caption_overlay(self):
        style = explainer_runner.get_style("vox-halftone")
        html = explainer_runner.build_injected_scene_html(
            "Synced title",
            [
                {"heading": "One", "text": "First", "voiceover": "First line.", "start": 0.0, "end": 2.4},
                {"heading": "Two", "text": "Second", "voiceover": "Second line.", "start": 2.4, "end": 5.0},
            ],
            style,
            "9:16",
            "en",
            5.5,
            captions=[{"start": 0.25, "end": 2.4, "text": "First line."}],
        )
        self.assertIn("explainer-injected-captions", html)
        self.assertIn('"start": 0.0', html)
        self.assertIn('"start": 2.4', html)
        self.assertIn("First line.", html)
        self.assertIn("updateCaption", html)

    def test_load_style_guide_and_runtime_modules(self):
        guide = explainer_runner.load_style_guide("vox-halftone")
        self.assertGreater(len(guide), 50)
        self.assertLessEqual(len(guide), 6000)
        self.assertEqual(explainer_runner.load_style_guide("does-not-exist"), "")
        self.assertEqual(explainer_runner.load_style_guide("../etc"), "")

        modules = explainer_runner.detect_style_runtime_modules("vox-halftone")
        self.assertIn("/core/runtime/stage.js", modules)
        self.assertIn("three", modules)
        self.assertEqual(explainer_runner.detect_style_runtime_modules("does-not-exist"), [])

    def test_inject_explainer_fonts_adds_bundled_faces(self):
        src = "<html><head><title>x</title></head><body>hi</body></html>"
        html = explainer_runner.inject_explainer_fonts(src)
        for token in (
            "Space Grotesk", "Instrument Serif", "Syne", "JetBrains Mono",
            "/fonts/SpaceGrotesk-700.woff2", "@font-face",
        ):
            self.assertIn(token, html)
        self.assertIn("/* explainer-bundled-fonts */", html)
        twice = explainer_runner.inject_explainer_fonts(html)
        self.assertEqual(
            twice.count('explainer-bundled-fonts">'),
            html.count('explainer-bundled-fonts">'),
        )

    def test_voice_picker_supports_indonesian_and_english(self):
        self.assertEqual(explainer_runner._pick_voice("id", ""), "id-ID-ArdiNeural")
        self.assertEqual(explainer_runner._pick_voice("id", "female"), "id-ID-GadisNeural")
        self.assertEqual(explainer_runner._pick_voice("en", ""), "en-US-AndrewNeural")
        self.assertEqual(explainer_runner._pick_voice("en", "female"), "en-US-AvaNeural")


if __name__ == "__main__":
    unittest.main()
