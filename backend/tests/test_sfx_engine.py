"""Smart SFX 3-tier engine tests (waterfall, cache, anti-doubling, fail-open)."""

import json
import os
import sys
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from hooks import agent_hook  # noqa: E402
from services import sfx_engine  # noqa: E402


def _write_dummy(path, data=b"RIFF" + b"\x00" * 80):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, "wb") as f:
        f.write(data)


def _fake_normalize(src, dest, **kwargs):
    _write_dummy(dest)
    return dest


class SfxWaterfallTests(unittest.TestCase):
    def test_tier1_local_foley_wins_and_caches(self):
        with tempfile.TemporaryDirectory() as tmp:
            lib = os.path.join(tmp, "lib")
            cache = os.path.join(tmp, "cache")
            _write_dummy(os.path.join(lib, "clay_pop_soft.wav"))
            env = {
                "ENABLE_SMART_SFX": "1",
                "SFX_LIBRARY_DIR": lib,
                "SFX_CACHE_DIR": cache,
            }
            with patch.dict(os.environ, env):
                with patch.object(sfx_engine, "_probe_duration", return_value=0.6), \
                        patch.object(sfx_engine, "_normalize_to_wav", side_effect=_fake_normalize) as norm:
                    res = sfx_engine.resolve_sfx("clay_pop")
                    self.assertIsNotNone(res)
                    self.assertEqual(res["tier"], "local_real")
                    self.assertTrue(os.path.isfile(res["path"]))
                    self.assertEqual(norm.call_count, 1)

                    # second call hits disk cache with zero normalization work
                    again = sfx_engine.resolve_sfx("clay_pop")
                    self.assertIsNotNone(again)
                    self.assertEqual(again["path"], res["path"])
                    self.assertEqual(again["tier"], "local_real")
                    self.assertEqual(norm.call_count, 1)

    def test_tier2_openverse_cc0_then_cache(self):
        with tempfile.TemporaryDirectory() as tmp:
            lib = os.path.join(tmp, "lib")
            os.makedirs(lib)
            cache = os.path.join(tmp, "cache")
            calls = []

            def fake_get(url, **kwargs):
                calls.append((url, kwargs))
                if "api.openverse.org" in url:
                    return SimpleNamespace(
                        status_code=200,
                        json=lambda: {"results": [
                            {"duration": 9.0, "url": "https://cdn.example/long.mp3"},
                            {"duration": 1.2, "url": "https://cdn.example/short.mp3",
                             "title": "Whoosh", "creator": "Alice", "license": "cc0"},
                        ]},
                    )
                return SimpleNamespace(status_code=200, content=b"ID3fakeaudio")

            env = {
                "ENABLE_SMART_SFX": "1",
                "SFX_LIBRARY_DIR": lib,
                "SFX_CACHE_DIR": cache,
                "OPENVERSE_SFX_ENABLED": "1",
            }
            with patch.dict(os.environ, env):
                with patch.object(sfx_engine, "httpx") as mock_httpx, \
                        patch.object(sfx_engine, "_probe_duration", return_value=1.2), \
                        patch.object(sfx_engine, "_normalize_to_wav", side_effect=_fake_normalize):
                    mock_httpx.get.side_effect = fake_get
                    res = sfx_engine.resolve_sfx("whoosh")
                    self.assertIsNotNone(res)
                    self.assertEqual(res["tier"], "openverse_cc0")
                    self.assertEqual(res["attribution"]["creator"], "Alice")
                    # API request asks for CC0 sound effects
                    api_params = calls[0][1]["params"]
                    self.assertEqual(api_params["license"], "cc0")
                    self.assertEqual(api_params["category"], "sound_effect")
                    self.assertEqual(len(calls), 2)

                    again = sfx_engine.resolve_sfx("whoosh")
                    self.assertIsNotNone(again)
                    self.assertEqual(again["path"], res["path"])
                    # cache hit: no new HTTP calls
                    self.assertEqual(len(calls), 2)

    def test_tier3_earshot_when_online_fails(self):
        with tempfile.TemporaryDirectory() as tmp:
            lib = os.path.join(tmp, "lib")
            os.makedirs(lib)
            cache = os.path.join(tmp, "cache")
            env = {
                "ENABLE_SMART_SFX": "1",
                "SFX_LIBRARY_DIR": lib,
                "SFX_CACHE_DIR": cache,
                "OPENVERSE_SFX_ENABLED": "0",
            }

            def fake_run(cmd, **kwargs):
                if isinstance(cmd, list) and cmd and "make" in cmd:
                    out_idx = cmd.index("-o") + 1
                    _write_dummy(cmd[out_idx], b"RIFF0000WAVEfmt fakewav")
                    return SimpleNamespace(returncode=0, stdout="", stderr="")
                return SimpleNamespace(returncode=1, stdout="", stderr="")

            with patch.dict(os.environ, env):
                with patch.object(sfx_engine, "subprocess") as mock_sub, \
                        patch.object(sfx_engine, "_probe_duration", return_value=0.5), \
                        patch.object(sfx_engine, "_normalize_to_wav", side_effect=_fake_normalize):
                    mock_sub.run.side_effect = fake_run
                    res = sfx_engine.resolve_sfx("ink_scratch")
                    self.assertIsNotNone(res)
                    self.assertEqual(res["tier"], "earshot")
                    cmd = mock_sub.run.call_args_list[0][0][0]
                    self.assertIn("make", cmd)
                    self.assertIn("pen stroke on paper", cmd)

    def test_all_tiers_fail_returns_none_and_fail_open(self):
        with tempfile.TemporaryDirectory() as tmp:
            env = {
                "ENABLE_SMART_SFX": "1",
                "SFX_LIBRARY_DIR": os.path.join(tmp, "missing"),
                "SFX_CACHE_DIR": os.path.join(tmp, "cache"),
                "OPENVERSE_SFX_ENABLED": "0",
            }
            with patch.dict(os.environ, env):
                with patch.object(sfx_engine, "_tier3_earshot", return_value=None):
                    self.assertIsNone(sfx_engine.resolve_sfx("unknown_intent"))

            with patch.dict(os.environ, {"ENABLE_SMART_SFX": "0"}):
                out_wav = os.path.join(tmp, "sfx.wav")
                report = sfx_engine.build_sfx_track([{"t": 1.0, "sfx": "whoosh"}], 10.0, out_wav)
                self.assertFalse(report["ok"])
                self.assertIsNone(report["path"])
                self.assertFalse(sfx_engine.mix_sfx_into_video(os.path.join(tmp, "v.mp4"), [{"t": 1, "sfx": "whoosh"}]))


class SfxTrackTests(unittest.TestCase):
    def test_anti_doubling_dedupes_close_events(self):
        with tempfile.TemporaryDirectory() as tmp:
            out_wav = os.path.join(tmp, "sfx_track.wav")
            clip = os.path.join(tmp, "clip.wav")
            _write_dummy(clip)
            env = {"ENABLE_SMART_SFX": "1", "SFX_GAIN_DB": "-18"}
            events = [
                {"t": 1.0, "sfx": "whoosh"},
                {"t": 1.1, "sfx": "whoosh"},
                {"t": 3.0, "sfx": "paper_fold"},
            ]
            with patch.dict(os.environ, env), \
                    patch.object(sfx_engine, "resolve_sfx", return_value={"path": clip, "tier": "local_real"}), \
                    patch.object(sfx_engine, "_render_sfx_track", side_effect=lambda clips, dur, out: (_write_dummy(out) or True)):
                report = sfx_engine.build_sfx_track(events, 8.0, out_wav)
            self.assertTrue(report["ok"])
            self.assertEqual(report["events_requested"], 3)
            self.assertEqual(report["events_placed"], 2)
            self.assertEqual(report["dropped_duplicates"], 1)
            self.assertEqual(report["tiers_used"], {"local_real": 2})
            report_path = os.path.join(tmp, "sfx_report.json")
            self.assertTrue(os.path.isfile(report_path))
            with open(report_path, encoding="utf-8") as f:
                saved = json.load(f)
            self.assertEqual(saved["dropped_duplicates"], 1)
            self.assertEqual(saved["lufs_target"], -14)

    def test_style_default_sfx_mapping_in_agent_hook(self):
        def cue(style, **extra):
            base = {
                "id": f"cue_{style}",
                "template": "custom_html",
                "mode": "cutaway",
                "start_offset": 4.0,
                "duration": 4.0,
                "style": style,
                "data": {"html": "<svg><path d='M0 0'/></svg>"},
            }
            base.update(extra)
            return base

        cues = agent_hook.sanitize_motion_cues([
            cue("clay_motion"),
            cue("ink_motion", id="cue_b", start_offset=15.0),
            cue("origami", id="cue_c", start_offset=26.0),
            cue("clay_motion", id="cue_d", start_offset=37.0, sfx="coin_drop"),
        ], 60.0)
        self.assertEqual(
            [c.get("sfx") for c in cues],
            ["clay_pop", "ink_scratch", "paper_fold", "coin_drop"],
        )


if __name__ == "__main__":
    unittest.main()
