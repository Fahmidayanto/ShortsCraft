"""Offline regression checks: python -m unittest discover -s tests -p test_llm_backend.py -v"""
import json
import os
import unittest
from unittest.mock import patch

import httpx
from pydantic import ValidationError

import services.gemini_worker as gemini_worker
import services.llm_backend as llm_backend


class LLMResponseTest(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, {
            "LLM_PROVIDER": "openai",
            "LLM_BASE_URL": "https://llm.example/v1/package",
            "LLM_MODEL": "kimi-k3",
            "LLM_API_KEY": "test-key",
        })
        self.env.start()
        self.addCleanup(self.env.stop)
        self.payload = {"windows": [{
            "id": "w1", "start": 0, "end": 90, "score": 85, "reason": "Clear hook",
        }]}

    def generate(self, response):
        def handle(request):
            self.assertEqual(str(request.url), "https://llm.example/v1/package/chat/completions")
            self.assertEqual(json.loads(request.content)["model"], "kimi-k3")
            return response

        with patch.object(llm_backend, "_client", side_effect=lambda: httpx.Client(
                transport=httpx.MockTransport(handle))):
            return llm_backend.generate_json("Score this window", gemini_worker.ScoreResponse)

    def stream(self, payload, usage=None):
        text = json.dumps(payload)
        split = len(text) // 2
        chunks = [{"choices": [{"delta": {"content": part}}]}
                  for part in (text[:split], text[split:])]
        if usage is not None:
            chunks.append({"choices": [], "usage": usage})
        body = "".join(f"data: {json.dumps(chunk)}\n\n" for chunk in chunks)
        return httpx.Response(200, headers={"content-type": "text/event-stream"},
                              text=body + "data: [DONE]\n\n")

    def test_stream_returns_validated_windows_and_usage(self):
        result, cost = self.generate(self.stream(self.payload, {
            "prompt_tokens": 120, "completion_tokens": 45,
        }))
        self.assertEqual(result, self.payload)
        self.assertEqual((cost["input_tokens"], cost["output_tokens"]), (120, 45))

    def test_stream_without_usage_defaults_to_zero(self):
        result, cost = self.generate(self.stream(self.payload))
        self.assertEqual(result, self.payload)
        self.assertEqual((cost["input_tokens"], cost["output_tokens"]), (0, 0))

    def test_non_stream_response_preserves_usage(self):
        result, cost = self.generate(httpx.Response(200, json={
            "choices": [{"message": {"content": json.dumps(self.payload)}}],
            "usage": {"prompt_tokens": 90, "completion_tokens": 30},
        }))
        self.assertEqual(result, self.payload)
        self.assertEqual((cost["input_tokens"], cost["output_tokens"]), (90, 30))

    def test_stream_still_rejects_invalid_schema(self):
        with self.assertRaises(ValidationError):
            self.generate(self.stream({"windows": [{"id": "w1"}]}))


class DetailClipContractTest(unittest.TestCase):
    def test_detail_schema_captures_complete_thought_evidence(self):
        clip = gemini_worker.DetailClipModel(
            start=10,
            end=35,
            source_window_id="window_001",
            opening_quote="Kenapa hidup terasa tertinggal?",
            closing_quote="Lu masih belum ketinggalan.",
            core_message="Perasaan tertinggal bukan akhir hidup.",
            payoff="Lu masih belum ketinggalan.",
            complete_thought=True,
            predicted_score=88,
            video_description_for_tiktok="Description",
            video_description_for_instagram="Description",
            video_title_for_youtube_short="Title",
            viral_hook_text="Lu belum ketinggalan",
            punchlines=[12.5, 24.0],
        )

        self.assertTrue(clip.complete_thought)
        self.assertEqual(clip.closing_quote, "Lu masih belum ketinggalan.")
        self.assertEqual(clip.punchlines, [12.5, 24.0])

    def test_detail_prompt_prioritizes_complete_thought_over_clip_count(self):
        prompt = gemini_worker.DETAIL_PROMPT_TEMPLATE
        normalized_prompt = " ".join(prompt.lower().split())

        self.assertIn("opening_quote", prompt)
        self.assertIn("closing_quote", prompt)
        self.assertIn("complete_thought", prompt)
        self.assertIn("quality and completeness", prompt.lower())
        self.assertIn("skip", prompt.lower())
        self.assertIn("exactly 1 relevant emoji", normalized_prompt)
        self.assertIn("punchlines", prompt)
        self.assertIn("absolute source seconds", normalized_prompt)
        self.assertIn("5 seconds apart", normalized_prompt)


if __name__ == "__main__":
    unittest.main()
