"""Offline regression checks: python -m unittest discover -s tests -p test_llm_backend.py -v"""
import json
import os
import unittest
from unittest.mock import patch

import httpx
from pydantic import ValidationError

import gemini_worker
import llm_backend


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


if __name__ == "__main__":
    unittest.main()
