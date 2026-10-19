import sys
from pathlib import Path
import unittest


sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import engine.hooks as hooks


class HookHeadlineTest(unittest.TestCase):
    def test_adds_fallback_emoji_when_llm_omits_it(self):
        headline = hooks.normalize_hook_headline("Gagal itu murah, penyesalan itu mahal")

        self.assertEqual(headline, "Gagal itu murah, penyesalan itu mahal 🔥")
        self.assertEqual(len(hooks._EMOJI_RE.findall(headline)), 1)

    def test_keeps_only_one_when_llm_returns_adjacent_emojis(self):
        self.assertEqual(hooks.normalize_hook_headline("Fakta penting 🔥🚀"), "Fakta penting 🔥")

    def test_normalizes_llm_output_to_overlay_contract(self):
        self.assertTrue(hasattr(hooks, "normalize_hook_headline"))
        headline = hooks.normalize_hook_headline(
            "  🔥  Hook ini sangat panjang untuk menguji batas karakter dan kata "
            "sekarang 🚀 tambahan yang tidak boleh tampil  "
        )

        self.assertLessEqual(len(headline), 60)
        self.assertLessEqual(len(headline.split()), 10)
        self.assertEqual(len(hooks._EMOJI_RE.findall(headline)), 1)
        self.assertTrue(headline.startswith("🔥 Hook ini"))
        self.assertNotIn("  ", headline)

    def test_reserves_word_and_character_budget_for_required_emoji(self):
        headline = hooks.normalize_hook_headline(
            "satu dua tiga empat lima enam tujuh delapan sembilan sepuluh sebelas",
            max_words=10,
            max_chars=35,
        )

        self.assertLessEqual(len(headline), 35)
        self.assertLessEqual(len(headline.split()), 10)
        self.assertEqual(len(hooks._EMOJI_RE.findall(headline)), 1)

    def test_headline_card_has_wide_minimum_and_never_exceeds_target(self):
        self.assertEqual(hooks._headline_box_width(180, 900, padding_x=30), 765)
        self.assertEqual(hooks._headline_box_width(880, 900, padding_x=30), 900)


if __name__ == "__main__":
    unittest.main()
