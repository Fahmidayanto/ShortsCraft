"""Text-only LLM backend for the moment picker: any OpenAI-compatible server.

Ollama, LM Studio, vLLM, llama.cpp's server, LocalAI and OpenRouter all speak
``POST {base}/chat/completions``. When ``LLM_BASE_URL`` is set (or
``LLM_PROVIDER=openai``), the transcript scoring and detail passes in
``main.get_viral_clips`` go here instead of Gemini, so a self-hosted install
can run the whole pipeline without a Google key.

What stays on Gemini, because it needs a model that can look at frames or a
video file: the layout picker (``layout_picker.py``), the on-screen content
detector (``screencast_layout.py``) and the silent-video path
(``main.get_visual_clips``). Without a Gemini key those degrade the way they
already did: the first two return "none", the third fails the job with a clear
message. Nothing in this module is imported by them.

Structured output: the prompts already spell out the exact JSON shape, so a
plain ``json_object`` mode is enough for most models. The request first asks
for ``json_schema`` (Ollama, vLLM, llama.cpp and LM Studio enforce it); a
server that rejects that field gets the same request again with
``json_object``, then with no ``response_format`` at all. Whatever comes back
is validated with the same pydantic model Gemini's ``response_schema`` uses,
so ``main.py`` sees one shape regardless of provider.
"""
from __future__ import annotations

import json
import os
from typing import Optional, Tuple, Type

import httpx
from pydantic import BaseModel

DEFAULT_MODEL = "llama3.1:8b"
DEFAULT_TIMEOUT = 600.0  # local models on CPU are slow; a scoring batch can take minutes


def provider() -> str:
    """``"openai"`` when a compatible endpoint is configured, else ``"gemini"``."""
    explicit = (os.environ.get("LLM_PROVIDER") or "").strip().lower()
    if explicit in ("openai", "ollama", "local", "openai-compatible"):
        return "openai"
    if explicit == "gemini":
        return "gemini"
    return "openai" if base_url() else "gemini"


def base_url() -> str:
    url = (os.environ.get("LLM_BASE_URL") or "").strip().rstrip("/")
    if url.endswith("/chat/completions"):
        url = url[:-len("/chat/completions")].rstrip("/")
    return url


def model_name() -> str:
    return (os.environ.get("LLM_MODEL") or "").strip() or DEFAULT_MODEL


def active() -> bool:
    """True when the moment picker should call the OpenAI-compatible server."""
    return provider() == "openai" and bool(base_url())


def describe() -> Optional[dict]:
    """What ``/api/config`` tells the dashboard, or ``None`` when inactive."""
    if not active():
        return None
    return {"provider": "openai", "model": model_name(), "baseUrl": base_url()}


def _timeout() -> float:
    try:
        return float(os.environ.get("LLM_TIMEOUT") or DEFAULT_TIMEOUT)
    except ValueError:
        return DEFAULT_TIMEOUT


def _headers() -> dict:
    # Ollama ignores the key but the OpenAI client convention (and vLLM with
    # --api-key) wants the header present; "ollama" is the documented placeholder.
    key = (os.environ.get("LLM_API_KEY") or "ollama").strip()
    return {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}


def _client(**kwargs) -> httpx.Client:
    """Factory so tests can swap in ``httpx.MockTransport``."""
    return httpx.Client(timeout=_timeout(), **kwargs)


def _response_formats(schema: Type[BaseModel]):
    name = getattr(schema, "__name__", "response").lower()
    yield {"type": "json_schema",
           "json_schema": {"name": name, "schema": schema.model_json_schema()}}
    yield {"type": "json_object"}
    yield None


def _is_format_rejection(resp: httpx.Response) -> bool:
    if resp.status_code not in (400, 422):
        return False
    body = resp.text.lower()
    return "response_format" in body or "json_schema" in body or "json_object" in body \
        or "format" in body


def generate_json(prompt: str, schema: Type[BaseModel], model: Optional[str] = None,
                  ) -> Tuple[dict, Optional[dict]]:
    """One chat completion that must come back as JSON matching ``schema``.

    Returns ``(parsed_dict, cost_analysis)`` in the exact shape
    ``main._run_gemini_stage`` returns, so the caller does not branch on the
    provider. Raises on HTTP errors, empty bodies and schema violations; the
    retry policy lives in the caller, same as for Gemini.
    """
    try:
        from . import gemini_worker  # local import: keeps this module free of the google SDK
    except (ImportError, ValueError):
        import services.gemini_worker as gemini_worker

    url = f"{base_url()}/chat/completions"
    model = model or model_name()
    messages = [
        {"role": "system", "content": "You answer with a single JSON object and nothing else."},
        {"role": "user", "content": prompt},
    ]
    last_rejection: Optional[str] = None
    text = ""
    usage = {}
    with _client() as client:
        for fmt in _response_formats(schema):
            body = {"model": model, "messages": messages, "temperature": 0.2, "stream": True, "stream_options": {"include_usage": True}}
            if fmt is not None:
                body["response_format"] = fmt
            with client.stream("POST", url, json=body, headers=_headers()) as resp:
                if fmt is not None and resp.status_code in (400, 422):
                    err_peek = resp.read().decode(errors="ignore").lower()
                    if any(k in err_peek for k in ("response_format", "json_schema", "json_object", "format")):
                        last_rejection = err_peek[:200]
                        continue
                if resp.status_code >= 400:
                    err_text = resp.read().decode(errors="ignore")[:300]
                    raise RuntimeError(
                        f"LLM server {resp.status_code} from {url}: {err_text}")

                ctype = resp.headers.get("content-type", "")
                if "text/event-stream" in ctype:
                    parts = []
                    for line in resp.iter_lines():
                        line = line.strip()
                        if not line or not line.startswith("data:"):
                            continue
                        data_str = line[5:].strip()
                        if data_str == "[DONE]":
                            break
                        try:
                            chunk = json.loads(data_str)
                            choices = chunk.get("choices") or []
                            if choices:
                                delta = choices[0].get("delta") or {}
                                delta_text = delta.get("content") or choices[0].get("text") or ""
                                if delta_text:
                                    parts.append(delta_text)
                            if chunk.get("usage"):
                                usage = chunk["usage"]
                        except Exception:
                            pass
                    text = "".join(parts)
                else:
                    raw_body = resp.read().decode(errors="ignore")
                    try:
                        data = json.loads(raw_body)
                        choices = data.get("choices") or []
                        if choices:
                            msg = choices[0].get("message") or {}
                            text = msg.get("content") or ""
                            if isinstance(text, list):
                                text = "".join(p.get("text", "") for p in text if isinstance(p, dict))
                        usage = data.get("usage") or {}
                    except Exception:
                        text = raw_body
                break
        else:
            raise RuntimeError(
                f"LLM server rejected every response_format variant: {last_rejection}")

    parsed = gemini_worker._parse_json_response_text(text)
    # Validate against the same schema Gemini enforces server-side, so a
    # local model that drops a field fails here with a readable error
    # (retried by the caller) instead of deep inside the clip pipeline.
    validated = schema.model_validate(parsed).model_dump()

    is_local_host = any(h in base_url().lower() for h in ("localhost", "127.0.0.1", "::1", "0.0.0.0", "ollama"))
    prices = None
    try:
        from pipeline.clip_selection import lookup_model_prices
        prices = lookup_model_prices(model)
    except Exception:
        pass
    if prices is None and not is_local_host:
        prices = (0.10, 0.10)

    in_price, out_price = prices if prices else (0.0, 0.0)
    p_tok = int(usage.get("prompt_tokens") or 0)
    c_tok = int(usage.get("completion_tokens") or 0)
    in_cost = (p_tok / 1_000_000) * in_price
    out_cost = (c_tok / 1_000_000) * out_price

    cost = {
        "input_tokens": p_tok,
        "output_tokens": c_tok,
        "thinking_tokens": 0,
        "input_cost": in_cost,
        "output_cost": out_cost,
        "total_cost": in_cost + out_cost,
        "model": model,
        "price_estimated": not is_local_host and (prices is None or prices == (0.10, 0.10)),
        "local": is_local_host,
    }
    return validated, cost
