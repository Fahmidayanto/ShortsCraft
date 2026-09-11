import json
from pathlib import Path
import sys
import unittest


sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from clip_selection import build_semantic_units, resolve_clip_boundaries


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
                self.assertEqual(result["start"], words[case["expected_start_index"]]["s"])
                self.assertEqual(result["end"], words[case["expected_end_index"]]["e"])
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

    def test_returns_no_words_reason_for_empty_transcript(self):
        result = resolve_clip_boundaries(1, 10, [], video_duration=20)

        self.assertFalse(result["valid"])
        self.assertEqual(result["reason"], "NO_WORDS")


if __name__ == "__main__":
    unittest.main()
