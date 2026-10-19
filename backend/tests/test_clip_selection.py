import json
from pathlib import Path
import sys
import unittest


sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from pipeline.clip_selection import (
    build_semantic_units,
    quote_is_grounded,
    resolve_clip_boundaries,
    resolve_short_candidates,
)


FIXTURE = Path(__file__).parent / "fixtures" / "clip_boundary_latest.json"


def timed_words(tokens, step=0.4, gaps=None):
    gaps = gaps or {}
    cursor = 0.0
    words = []
    for index, token in enumerate(tokens):
        cursor += gaps.get(index, 0.0)
        words.append({"w": token, "s": cursor, "e": cursor + step})
        cursor += step
    return words


class SemanticUnitTest(unittest.TestCase):
    def test_builds_units_from_sentence_punctuation(self):
        words = timed_words(["Kalimat", "pertama.", "Kalimat", "kedua?", "Selesai!"])

        units = build_semantic_units(words)

        self.assertEqual([unit["text"] for unit in units], [
            "Kalimat pertama.", "Kalimat kedua?", "Selesai!",
        ])

    def test_uses_silence_when_transcript_has_no_punctuation(self):
        words = timed_words(
            ["gagasan", "pertama", "gagasan", "kedua"],
            gaps={2: 0.9},
        )

        units = build_semantic_units(words, pause_threshold=0.65)

        self.assertEqual([unit["text"] for unit in units], [
            "gagasan pertama", "gagasan kedua",
        ])
        self.assertEqual(units[0]["boundary_type"], "silence")


class BoundaryRegressionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.cases = json.loads(FIXTURE.read_text(encoding="utf-8"))

    def test_latest_clips_expand_to_complete_sentence_boundaries(self):
        for case in self.cases:
            with self.subTest(case=case["name"]):
                words = timed_words(case["tokens"])
                result = resolve_clip_boundaries(
                    words[case["proposed_start_index"]]["s"],
                    words[case["proposed_end_index"]]["e"],
                    words,
                    video_duration=words[-1]["e"],
                    min_duration=0,
                    max_duration=60,
                    max_lead=0,
                    max_tail=0,
                )

                self.assertTrue(result["valid"], result)
                self.assertAlmostEqual(
                    result["start"], words[case["expected_start_index"]]["s"], places=3,
                )
                self.assertAlmostEqual(
                    result["end"], words[case["expected_end_index"]]["e"], places=3,
                )
                self.assertIn("semantic_boundary", result["repair_actions"])

    def test_extends_by_whole_units_to_reach_minimum_duration(self):
        words = timed_words([
            "Hook", "selesai.",
            "Penjelasan", "juga", "selesai.",
            "Payoff", "terakhir.",
        ], step=1.0)

        result = resolve_clip_boundaries(
            0, 2, words, video_duration=7,
            min_duration=5, max_duration=10,
            max_lead=0, max_tail=0,
        )

        self.assertTrue(result["valid"], result)
        self.assertEqual(result["end"], 5.0)
        self.assertEqual(result["status"], "repaired")

    def test_natural_lead_and_tail_can_satisfy_minimum_without_extra_sentence(self):
        words = timed_words(
            ["Previous.", "Chosen", "sentence.", "Next", "unrelated."],
            step=1.0,
            gaps={1: 0.2, 3: 0.2},
        )

        result = resolve_clip_boundaries(
            1.2, 3.2, words, video_duration=5.4,
            min_duration=2.2, max_duration=10,
            max_lead=0.35, max_tail=0.45,
        )

        self.assertTrue(result["valid"])
        self.assertEqual(result["closing_text"], "Chosen sentence.")
        self.assertAlmostEqual(result["start"], 1.1, places=3)
        self.assertAlmostEqual(result["end"], 3.3, places=3)

    def test_rejects_one_incomplete_unit_that_exceeds_maximum_duration(self):
        words = timed_words(
            ["kata"] * 20 + ["selesai."],
            step=1.0,
        )

        result = resolve_clip_boundaries(
            2, 8, words, video_duration=21,
            min_duration=5, max_duration=10,
        )

        self.assertFalse(result["valid"])
        self.assertEqual(result["reason"], "DURATION_OVERFLOW")

    def test_preserves_a_clip_already_on_complete_boundaries(self):
        words = timed_words(["Hook", "jelas.", "Kalimat", "lain."])

        result = resolve_clip_boundaries(
            0, 0.8, words, video_duration=1.6,
            min_duration=0, max_duration=10,
            max_lead=0, max_tail=0,
        )

        self.assertTrue(result["valid"])
        self.assertEqual((result["start"], result["end"]), (0.0, 0.8))
        self.assertEqual(result["status"], "valid")

    def test_start_anchor_lead_in_selects_the_upcoming_sentence(self):
        words = timed_words(["Previous.", "New", "thought."])

        result = resolve_clip_boundaries(
            0.2, 1.2, words, video_duration=1.2,
            min_duration=0, max_duration=10,
            max_lead=0.35, max_tail=0,
        )

        self.assertTrue(result["valid"])
        self.assertEqual(result["opening_text"], "New thought.")
        self.assertEqual(result["start"], 0.4)

    def test_end_anchor_tail_selects_the_previous_sentence(self):
        words = timed_words(
            ["First", "done.", "Next", "thought."],
            gaps={2: 0.4},
        )

        result = resolve_clip_boundaries(
            0, 1.0, words, video_duration=2.0,
            min_duration=0, max_duration=10,
            max_lead=0, max_tail=0.45,
        )

        self.assertTrue(result["valid"])
        self.assertEqual(result["closing_text"], "First done.")
        self.assertEqual(result["end"], 1.0)

    def test_returns_no_words_reason_for_empty_transcript(self):
        result = resolve_clip_boundaries(1, 10, [], video_duration=20)

        self.assertFalse(result["valid"])
        self.assertEqual(result["reason"], "NO_WORDS")

    def test_rejects_dangling_end_when_no_completion_exists(self):
        words = timed_words(["Gua", "bertanggung", "jawab", "terhadap"])

        result = resolve_clip_boundaries(
            0, 1.6, words, video_duration=1.6,
            min_duration=0, max_duration=10,
        )

        self.assertFalse(result["valid"])
        self.assertEqual(result["reason"], "DANGLING_END")

    def test_terminal_pronoun_is_a_complete_sentence_not_a_dangling_end(self):
        words = timed_words([
            "Semua", "berhasil", "karena", "diri", "lu.",
            "Kalimat", "berikutnya.",
        ])

        result = resolve_clip_boundaries(
            0, 2.0, words, video_duration=2.8,
            min_duration=0, max_duration=10,
            max_lead=0, max_tail=0,
        )

        self.assertTrue(result["valid"])
        self.assertEqual(result["closing_text"], "Semua berhasil karena diri lu.")
        self.assertEqual(result["end"], 2.0)

    def test_resolves_valid_candidates_and_drops_only_invalid_candidate(self):
        words = timed_words([
            "Hook", "pertama.", "Penjelasan", "selesai.",
            "Satu", "gagasan", "yang", "sangat", "panjang", "tanpa", "jeda", "selesai.",
        ], step=1.0)
        shorts = [
            {"start": 0, "end": 1, "predicted_score": 80},
            {"start": 5, "end": 7, "predicted_score": 90},
        ]

        valid, diagnostics = resolve_short_candidates(
            shorts, words, video_duration=12,
            min_duration=2, max_duration=4,
            max_lead=0, max_tail=0,
        )

        self.assertEqual(len(valid), 1)
        self.assertEqual((valid[0]["start"], valid[0]["end"]), (0.0, 2.0))
        self.assertEqual(len(diagnostics), 2)
        self.assertEqual(diagnostics[0]["status"], "repaired")
        self.assertEqual(diagnostics[1]["reason"], "DURATION_OVERFLOW")

    def test_quote_grounding_ignores_case_spacing_and_outer_punctuation(self):
        self.assertTrue(quote_is_grounded(
            '  "Lu tuh masih belum ketinggalan!" ',
            "Kalau lu lagi merasakan itu, lu tuh masih belum ketinggalan!",
        ))
        self.assertFalse(quote_is_grounded(
            "Lu sudah pasti gagal.",
            "Lu tuh masih belum ketinggalan.",
        ))

    def test_candidate_boundaries_follow_grounded_quotes_not_rough_llm_numbers(self):
        words = timed_words([
            "Intro", "yang", "tidak", "dipilih.",
            "Hook", "yang", "dipilih.",
            "Penjelasan", "utama.",
            "Payoff", "yang", "selesai.",
            "Topik", "berikutnya.",
        ], step=1.0)
        candidate = {
            "start": 1.0,
            "end": 9.0,
            "source_window_id": "window_001",
            "opening_quote": "Hook yang dipilih.",
            "closing_quote": "Payoff yang selesai.",
            "complete_thought": True,
        }

        valid, diagnostics = resolve_short_candidates(
            [candidate], words, video_duration=14,
            min_duration=0, max_duration=20,
            max_lead=0, max_tail=0,
            window_text_by_id={
                "window_001": " ".join(word["w"] for word in words),
            },
        )

        self.assertEqual(len(valid), 1)
        self.assertEqual((valid[0]["start"], valid[0]["end"]), (4.0, 12.0))
        self.assertIn("quote_alignment", diagnostics[0]["repair_actions"])


if __name__ == "__main__":
    unittest.main()
