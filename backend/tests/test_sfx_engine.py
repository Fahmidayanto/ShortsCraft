"""Smart SFX 3-tier engine tests (waterfall, cache, anti-doubling, fail-open)."""

import json
import os
import sys
import tempfile
import unittest
import wave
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
                            {"duration": 17266, "url": "https://cdn.example/long.mp3"},
                            {"duration": 3517, "url": "https://cdn.example/short.mp3",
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
                    self.assertNotIn("category", api_params)
                    self.assertEqual(api_params["q"], "soft whoosh transition")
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
                with patch.object(sfx_engine, "_resolve_earshot_bin", return_value="earshot"), \
                        patch.object(sfx_engine, "subprocess") as mock_sub, \
                        patch.object(sfx_engine, "_probe_duration", return_value=0.5), \
                        patch.object(sfx_engine, "_normalize_to_wav", side_effect=_fake_normalize):
                    mock_sub.run.side_effect = fake_run
                    res = sfx_engine.resolve_sfx("ink_scratch")
                    self.assertIsNotNone(res)
                    self.assertEqual(res["tier"], "earshot")
                    cmd = mock_sub.run.call_args_list[0][0][0]
                    self.assertIn("make", cmd)
                    self.assertIn("pen stroke on paper", cmd)

    def test_earshot_bin_resolves_from_active_venv(self):
        with tempfile.TemporaryDirectory() as tmp:
            bin_dir = os.path.join(tmp, "bin")
            os.makedirs(bin_dir)
            python_path = os.path.join(bin_dir, "python")
            _write_dummy(python_path)
            for name in ("earshot", "earshot.exe"):
                _write_dummy(os.path.join(bin_dir, name), b"bin")
            with patch.dict(os.environ, {"EARSHOT_BIN": ""}), \
                    patch.object(sfx_engine.sys, "executable", python_path):
                resolved = sfx_engine._resolve_earshot_bin()
            self.assertIsNotNone(resolved)
            self.assertEqual(os.path.dirname(resolved), bin_dir)

    def test_tier4_builtin_synth_produces_valid_wavs(self):
        with tempfile.TemporaryDirectory() as tmp:
            expected = {
                "clay_pop": 0.15,
                "ink_scratch": 0.28,
                "paper_fold": 0.24,
                "whoosh": 0.32,
            }
            for intent, min_duration in expected.items():
                with self.subTest(intent=intent):
                    res = sfx_engine._tier4_builtin_synth(intent, tmp)
                    self.assertIsNotNone(res)
                    self.assertEqual(res["tier"], "builtin_synth")
                    self.assertTrue(os.path.isfile(res["path"]))
                    with wave.open(res["path"], "rb") as wf:
                        self.assertEqual(wf.getnchannels(), 2)
                        self.assertEqual(wf.getsampwidth(), 2)
                        self.assertEqual(wf.getframerate(), 48000)
                        duration = wf.getnframes() / 48000.0
                    self.assertGreaterEqual(duration, min_duration - 0.01)

    def test_resolve_sfx_falls_back_to_tier4_when_other_tiers_fail(self):
        with tempfile.TemporaryDirectory() as tmp:
            env = {
                "ENABLE_SMART_SFX": "1",
                "SFX_LIBRARY_DIR": os.path.join(tmp, "missing"),
                "SFX_CACHE_DIR": os.path.join(tmp, "cache"),
                "OPENVERSE_SFX_ENABLED": "0",
            }
            with patch.dict(os.environ, env), \
                    patch.object(sfx_engine, "_tier3_earshot", return_value=None), \
                    patch.object(sfx_engine, "_normalize_to_wav", side_effect=_fake_normalize):
                res = sfx_engine.resolve_sfx("clay_pop")
            self.assertIsNotNone(res)
            self.assertEqual(res["tier"], "builtin_synth")
            self.assertTrue(os.path.isfile(res["path"]))

    def test_normalize_uses_requested_max_duration(self):
        with tempfile.TemporaryDirectory() as tmp:
            found = os.path.join(tmp, "long.mp3")
            _write_dummy(found)
            env = {
                "ENABLE_SMART_SFX": "1",
                "SFX_LIBRARY_DIR": os.path.join(tmp, "missing"),
                "SFX_CACHE_DIR": os.path.join(tmp, "cache"),
            }
            seen = {}

            def fake_normalize(src, dest, **kwargs):
                seen.update(kwargs)
                _write_dummy(dest)
                return dest

            with patch.dict(os.environ, env), \
                    patch.object(sfx_engine, "_tier1_local_foley", return_value={
                        "path": found, "tier": "local_real", "duration_sec": 5.8,
                    }), \
                    patch.object(sfx_engine, "_normalize_to_wav", side_effect=fake_normalize):
                res = sfx_engine.resolve_sfx("whoosh", max_duration=2.5)
            self.assertIsNotNone(res)
            self.assertEqual(seen.get("max_duration"), 2.5)

    def test_builtin_synth_skips_ffmpeg_normalization(self):
        with tempfile.TemporaryDirectory() as tmp:
            env = {
                "ENABLE_SMART_SFX": "1",
                "SFX_LIBRARY_DIR": os.path.join(tmp, "missing"),
                "SFX_CACHE_DIR": os.path.join(tmp, "cache"),
                "OPENVERSE_SFX_ENABLED": "0",
            }
            with patch.dict(os.environ, env), \
                    patch.object(sfx_engine, "_tier3_earshot", return_value=None), \
                    patch.object(sfx_engine, "_normalize_to_wav", side_effect=AssertionError("ffmpeg used")):
                res = sfx_engine.resolve_sfx("paper_fold")
            self.assertIsNotNone(res)
            self.assertEqual(res["tier"], "builtin_synth")
            self.assertTrue(os.path.isfile(res["path"]))

    def test_mix_persists_sfx_report_next_to_video(self):
        from types import SimpleNamespace

        with tempfile.TemporaryDirectory() as tmp:
            video = os.path.join(tmp, "clip_1.mp4")
            _write_dummy(video, b"video" * 400)

            def fake_build(events, duration, out_wav):
                _write_dummy(out_wav, b"RIFF" + b"\x00" * 80)
                _write_dummy(os.path.join(os.path.dirname(out_wav), "sfx_report.json"), b'{"ok":true}')
                return {"ok": True, "path": out_wav}

            def fake_run(cmd, **kwargs):
                target = cmd[-1]
                if target not in ("-", os.devnull):
                    _write_dummy(target, b"mixed" * 400)
                return SimpleNamespace(returncode=0, stderr="")

            with patch.dict(os.environ, {"ENABLE_SMART_SFX": "1"}), \
                    patch.object(sfx_engine, "_probe_duration", return_value=10.0), \
                    patch.object(sfx_engine, "build_sfx_track", side_effect=fake_build), \
                    patch.object(sfx_engine.subprocess, "run", side_effect=fake_run):
                mixed = sfx_engine.mix_sfx_into_video(video, [{"t": 1.0, "sfx": "whoosh"}])
            self.assertTrue(mixed)
            reports = [p for p in os.listdir(tmp) if p.startswith("sfx_report_") and p.endswith(".json")]
            self.assertEqual(len(reports), 1)

    def test_all_tiers_fail_returns_none_and_fail_open(self):
        with tempfile.TemporaryDirectory() as tmp:
            env = {
                "ENABLE_SMART_SFX": "1",
                "SFX_LIBRARY_DIR": os.path.join(tmp, "missing"),
                "SFX_CACHE_DIR": os.path.join(tmp, "cache"),
                "OPENVERSE_SFX_ENABLED": "0",
            }
            with patch.dict(os.environ, env):
                builtin = sfx_engine.resolve_sfx("unknown_intent")
                self.assertIsNotNone(builtin)
                self.assertEqual(builtin["tier"], "builtin_synth")

                with patch.object(sfx_engine, "_tier3_earshot", return_value=None), \
                        patch.object(sfx_engine, "_tier4_builtin_synth", return_value=None):
                    self.assertIsNone(sfx_engine.resolve_sfx("unknown_intent_no_cache"))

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

    def test_v2_default_enabled_and_three_3d_mapping(self):
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("ENABLE_SMART_SFX", None)
            self.assertTrue(sfx_engine.smart_sfx_enabled())
        with patch.dict(os.environ, {"ENABLE_SMART_SFX": "0"}):
            self.assertFalse(sfx_engine.smart_sfx_enabled())
        self.assertEqual(sfx_engine.STYLE_DEFAULT_SFX.get("three_3d"), "whoosh")

    def test_v2_pitch_jitter_applied_to_repeated_intent(self):
        with tempfile.TemporaryDirectory() as tmp:
            clip = os.path.join(tmp, "pop.wav")
            out_wav = os.path.join(tmp, "out.wav")
            _write_dummy(clip)
            captured = {}

            def fake_run(cmd, **kwargs):
                captured["cmd"] = cmd
                _write_dummy(cmd[-1])
                return SimpleNamespace(returncode=0)

            clips = [
                {"path": clip, "t": 1.0, "gain_db": -12.0, "intent": "clay_pop"},
                {"path": clip, "t": 4.0, "gain_db": -12.0, "intent": "clay_pop"},
                {"path": clip, "t": 7.0, "gain_db": -12.0, "intent": "clay_pop"},
            ]
            with patch.dict(os.environ, {"SFX_PITCH_JITTER": "1"}), \
                    patch.object(sfx_engine.subprocess, "run", side_effect=fake_run):
                ok = sfx_engine._render_sfx_track(clips, 10.0, out_wav)
            self.assertTrue(ok)
            fc = captured["cmd"][captured["cmd"].index("-filter_complex") + 1]
            # First occurrence has no asetrate; 2nd and 3rd carry different pitch factors
            self.assertNotIn("[1:a]asetrate=", fc)
            self.assertIn("[2:a]asetrate=", fc)
            self.assertIn("[3:a]asetrate=", fc)

    def test_v2_speech_adaptive_gain_clamping_and_fallback(self):
        with tempfile.TemporaryDirectory() as tmp:
            video = os.path.join(tmp, "clip.mp4")
            _write_dummy(video, b"vid")
            fake_proc = SimpleNamespace(returncode=0, stderr="mean_volume: -18.5 dB\nmax_volume: -2.0 dB\n")
            with patch.object(sfx_engine.subprocess, "run", return_value=fake_proc):
                mean_db = sfx_engine._measure_speech_mean_db(video)
            self.assertEqual(mean_db, -18.5)
            with patch.dict(os.environ, {"SFX_GAIN_DB": "", "SFX_SPEECH_OFFSET_DB": "4.0"}):
                self.assertEqual(sfx_engine.resolve_adaptive_gain_db(-18.5), -14.5)
                self.assertEqual(sfx_engine.resolve_adaptive_gain_db(-32.0), -20.0)
                self.assertEqual(sfx_engine.resolve_adaptive_gain_db(-6.0), -8.0)
                self.assertEqual(sfx_engine.resolve_adaptive_gain_db(None), -12.0)

    def test_v2_multi_variant_local_foley_and_exit_sfx(self):
        with tempfile.TemporaryDirectory() as tmp:
            _write_dummy(os.path.join(tmp, "clay_pop_1.wav"))
            _write_dummy(os.path.join(tmp, "clay_pop_2.wav"))
            with patch.dict(os.environ, {"SFX_LIBRARY_DIR": tmp}), \
                    patch.object(sfx_engine, "_probe_duration", return_value=0.5):
                r0 = sfx_engine._tier1_local_foley("clay_pop", 2.5, variant_idx=0)
                r1 = sfx_engine._tier1_local_foley("clay_pop", 2.5, variant_idx=1)
            self.assertIsNotNone(r0)
            self.assertIsNotNone(r1)
            self.assertNotEqual(r0["path"], r1["path"])

        with patch.dict(os.environ, {"SFX_EXIT_ENABLED": "1", "SFX_GAIN_DB": "-12"}):
            evs = sfx_engine.build_sfx_events_from_cues([
                {"start_offset": 5.0, "duration": 3.5, "mode": "cutaway", "style": "three_3d"},
            ])
        self.assertEqual(len(evs), 2)
        self.assertEqual(evs[0]["sfx"], "whoosh")
        self.assertEqual(evs[1]["sfx"], "whoosh")
        self.assertEqual(evs[1]["gain_db"], -18.0)

    def test_v2_build_sfx_track_rotates_local_foley_variants_end_to_end(self):
        with tempfile.TemporaryDirectory() as tmp:
            lib = os.path.join(tmp, "lib")
            cache = os.path.join(tmp, "cache")
            out_wav = os.path.join(tmp, "track.wav")
            _write_dummy(os.path.join(lib, "clay_pop_1.wav"))
            _write_dummy(os.path.join(lib, "clay_pop_2.wav"))
            seen_clips = []

            def fake_render(clips, dur, out):
                seen_clips.extend(clips)
                _write_dummy(out)
                return True

            env = {
                "ENABLE_SMART_SFX": "1",
                "SFX_LIBRARY_DIR": lib,
                "SFX_CACHE_DIR": cache,
            }
            with patch.dict(os.environ, env), \
                    patch.object(sfx_engine, "_probe_duration", return_value=0.5), \
                    patch.object(sfx_engine, "_normalize_to_wav", side_effect=_fake_normalize), \
                    patch.object(sfx_engine, "_render_sfx_track", side_effect=fake_render):
                report = sfx_engine.build_sfx_track(
                    [{"t": 1.0, "sfx": "clay_pop"}, {"t": 4.0, "sfx": "clay_pop"}],
                    10.0,
                    out_wav,
                )
            self.assertTrue(report["ok"])
            self.assertEqual(len(seen_clips), 2)
            self.assertNotEqual(seen_clips[0]["path"], seen_clips[1]["path"])

    def test_opt19_multi_beat_sfx_scheduling_and_micro_attenuation(self):
        with patch.dict(os.environ, {"SFX_EXIT_ENABLED": "0", "SFX_GAIN_DB": "-12"}):
            evs = sfx_engine.build_sfx_events_from_cues([
                {
                    "start_offset": 13.2,
                    "duration": 11.0,
                    "mode": "cutaway",
                    "style": "ink_motion",
                    "sfx": "ink_scratch",
                    "beats": [
                        {"id": "b1", "offset_sec": 0.2, "sfx": "ink_scratch", "kind": "beat"},
                        {"id": "b1b", "offset_sec": 1.8, "sfx": "ui_click", "kind": "micro"},
                        {"id": "b2", "offset_sec": 5.54, "sfx": "paper_fold", "kind": "beat"},
                        {"id": "b3", "offset_sec": 9.08, "sfx": "whoosh", "kind": "beat"},
                        {"id": "b4", "offset_sec": 9.85, "sfx": "stamp_hit", "kind": "beat"},
                    ],
                }
            ], default_gain_db=-12.0)
        # Beat 0 at 0.2s merges with entry SFX (no doubling); 4 later beats schedule cleanly -> 5 total
        self.assertEqual(
            [e["sfx"] for e in evs],
            ["ink_scratch", "ui_click", "paper_fold", "whoosh", "stamp_hit"],
        )
        self.assertAlmostEqual(evs[1]["t"], 13.2 + 1.8 - 0.06, places=2)
        self.assertEqual(evs[1]["gain_db"], -14.5)
        self.assertEqual(evs[2]["gain_db"], -12.0)
        self.assertAlmostEqual(evs[3]["t"], 13.2 + 9.08 - 0.06, places=2)


if __name__ == "__main__":
    unittest.main()
