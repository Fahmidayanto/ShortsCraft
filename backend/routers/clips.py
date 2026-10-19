import os
import re
import sys
import uuid
import glob
import json
import time
import math
import shutil
import asyncio
import subprocess
from typing import Optional, Dict, Any, List
from fastapi import APIRouter, Request, HTTPException, Header, Depends
from fastapi.responses import JSONResponse
from pydantic import BaseModel

import services.llm_backend as llm_backend
import engine.recut as recut
import pipeline.layout_ranges as layout_ranges
from engine.editor import VideoEditor
from engine.hooks import add_hook_to_video
from engine.translate import translate_video, get_supported_languages

from core.config import OUTPUT_DIR, UPLOAD_DIR, BILLING_ENABLED
from core.state import jobs
from core.dependencies import (
    JobOwnerGuard,
    get_current_job_owner,
    _resolve_guard,
    resolve_gemini,
    gemini_missing_error,
    require_managed_entitlement,
    reserve_managed_action,
    _strip_burned_captions as _dep_strip_burned_captions,
    _archive_clip_edit_bg as _dep_archive_clip_edit_bg,
)
from schemas.clips import (
    EditRequest,
    RerenderSegment,
    RerenderRequest,
    ReframeRequest,
    EffectsGenerateRequest,
    HookRequest,
    TranslateRequest,
)

if BILLING_ENABLED:
    from cloud import config as _cloud_config, metering as _metering
else:
    _cloud_config = None
    _metering = None

router = APIRouter(tags=["Clips & Editing"])


def _app_mod():
    return sys.modules.get("app")


def _get_output_dir() -> str:
    m = _app_mod()
    return getattr(m, "OUTPUT_DIR", OUTPUT_DIR) if m else OUTPUT_DIR


def _get_billing_enabled() -> bool:
    m = _app_mod()
    return getattr(m, "BILLING_ENABLED", BILLING_ENABLED) if m else BILLING_ENABLED


def _locate_source(job_id: str) -> Optional[str]:
    """Locate retained source video for a job, delegating to app._locate_source when present."""
    m = _app_mod()
    fn = getattr(m, "_locate_source", None) if m else None
    if callable(fn) and fn is not _locate_source:
        return fn(job_id)
    out_dir = _get_output_dir()
    job_dir = os.path.join(out_dir, job_id)
    meta_files = glob.glob(os.path.join(job_dir, "*_metadata.json"))
    if meta_files:
        try:
            with open(meta_files[0], "r", encoding="utf-8") as f:
                src_name = json.load(f).get("source_video")
            if src_name:
                safe = os.path.basename(src_name)
                for base in (job_dir, UPLOAD_DIR):
                    cand = os.path.join(base, safe)
                    if os.path.isfile(cand):
                        return cand
        except Exception:
            pass
    cands = sorted(glob.glob(os.path.join(UPLOAD_DIR, f"{glob.escape(job_id)}_*")))
    for cand in cands:
        if os.path.isfile(cand):
            return cand
    return None


def _signed_source_url(job_id: str) -> str:
    """Return signed or local URL for a job's source video."""
    m = _app_mod()
    fn = getattr(m, "_signed_source_url", None) if m else None
    if callable(fn) and fn is not _signed_source_url:
        return fn(job_id)
    return f"/api/source/{job_id}"


def _canonical_clip_file(output_dir: str, base_name: str, index: int) -> str:
    """The file to serve for clip ``index``, preferring the newest derived version."""
    m = _app_mod()
    fn = getattr(m, "_canonical_clip_file", None) if m else None
    if callable(fn) and fn is not _canonical_clip_file:
        return fn(output_dir, base_name, index)
    clean = f"{base_name}_clip_{index + 1}.mp4"
    try:
        derived = (
            glob.glob(os.path.join(output_dir, f"subtitled_*_{clean}"))
            + glob.glob(os.path.join(output_dir, f"recut_*_{clean}"))
            + glob.glob(os.path.join(output_dir, f"hooked_*_{clean}"))
            + glob.glob(os.path.join(output_dir, f"hook_{clean}"))
        )
    except Exception:
        derived = []
    if not derived:
        if os.path.exists(os.path.join(output_dir, clean)):
            return clean
        temps = glob.glob(os.path.join(output_dir, f"temp_*_clip_{index + 1}.mp4"))
        if temps and os.path.exists(temps[0]):
            return os.path.basename(temps[0])
        return clean
    return os.path.basename(max(derived, key=os.path.getmtime))


def _strip_burned_captions(output_dir: str, filename: str) -> str:
    """Walk ``subtitled_<ts>_`` prefixes back to the file without burned captions."""
    m = _app_mod()
    fn = getattr(m, "_strip_burned_captions", None) if m else None
    if callable(fn) and fn is not _strip_burned_captions:
        return fn(output_dir, filename)
    return _dep_strip_burned_captions(output_dir, filename)


def _strip_burned_hook(output_dir: str, filename: str) -> str:
    """Walk ``hooked_<ts>_`` (and legacy ``hook_``) prefixes back to the file without a burned hook."""
    m = _app_mod()
    fn = getattr(m, "_strip_burned_hook", None) if m else None
    if callable(fn) and fn is not _strip_burned_hook:
        return fn(output_dir, filename)
    while True:
        match = re.match(r"^(?:hooked_\d+_|hook_)(.+)$", filename)
        if not match or not os.path.exists(os.path.join(output_dir, match.group(1))):
            return filename
        filename = match.group(1)


def _reapply_captions(job_id: str, clip_index: int, video_path: str) -> Optional[str]:
    """Re-burn the default captions onto a freshly derived file."""
    m = _app_mod()
    fn = getattr(m, "_reapply_captions", None) if m else None
    if callable(fn) and fn is not _reapply_captions:
        return fn(job_id, clip_index, video_path)
    try:
        out_dir = _get_output_dir()
        meta_files = glob.glob(os.path.join(out_dir, job_id, "*_metadata.json"))
        if not meta_files:
            return None
        with open(meta_files[0], "r") as f:
            data = json.load(f)
        transcript = data.get("transcript")
        clips = data.get("shorts", [])
        if not transcript or clip_index >= len(clips):
            return None
        clip = clips[clip_index]
        import main as _main
        recipe_segments = (clip.get("recipe") or {}).get("segments")
        if recipe_segments:
            v_transcript = recut.virtual_transcript(transcript, recipe_segments)
            return _main.auto_caption_clip(
                video_path, v_transcript, 0.0, recut.total_duration(recipe_segments)
            )
        return _main.auto_caption_clip(video_path, transcript, clip["start"], clip["end"])
    except Exception as e:
        print(f"⚠️  Could not re-apply captions to {video_path}: {e}")
        return None


def _archive_clip_edit_bg(job_id: str, clip_index: int, filename: str):
    """Fire-and-forget R2 re-archive of an edited clip (managed jobs only)."""
    m = _app_mod()
    fn = getattr(m, "_archive_clip_edit_bg", None) if m else None
    if callable(fn) and fn is not _archive_clip_edit_bg:
        return fn(job_id, clip_index, filename)
    return _dep_archive_clip_edit_bg(job_id, clip_index, filename)


# --- LLM Connection Test & Caption Generation ---

class LLMTestRequest(BaseModel):
    provider: Optional[str] = "gemini"
    base_url: Optional[str] = None
    model: Optional[str] = None
    api_key: Optional[str] = None


@router.post("/api/llm/test")
async def test_llm_endpoint(req: LLMTestRequest):
    """Test connection to Gemini or any custom OpenAI-compatible LLM endpoint."""
    provider = (req.provider or "gemini").strip().lower()
    base_url = (req.base_url or "").strip().rstrip("/")
    model = (req.model or "").strip()
    api_key = (req.api_key or "").strip()

    is_docker = os.path.exists("/.dockerenv") or bool(os.environ.get("RUNNING_IN_DOCKER"))
    if is_docker and base_url:
        for local_host in ("localhost", "127.0.0.1"):
            if f"://{local_host}" in base_url:
                base_url = base_url.replace(f"://{local_host}", "://host.docker.internal")

    if provider == "gemini":
        if not api_key:
            return JSONResponse({"ok": False, "error": "Gemini API key is required"}, status_code=400)
        try:
            from google import genai
            client = genai.Client(api_key=api_key)
            client.models.list(config={"page_size": 1})
            return {"ok": True, "message": "Gemini API key is valid and connected."}
        except Exception as e:
            return JSONResponse({"ok": False, "error": f"Gemini error: {str(e)}"}, status_code=400)

    if not base_url:
        return JSONResponse({"ok": False, "error": "Base URL is required for custom LLM provider"}, status_code=400)

    test_model = model or "llama3.1:8b"
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    else:
        headers["Authorization"] = "Bearer ollama"

    import httpx
    try:
        async with httpx.AsyncClient(timeout=15.0) as http_client:
            payload = {
                "model": test_model,
                "messages": [{"role": "user", "content": "Hi"}],
                "max_tokens": 5,
                "temperature": 0.1
            }
            resp = await http_client.post(f"{base_url}/chat/completions", json=payload, headers=headers)
            if resp.status_code < 400:
                return {"ok": True, "message": f"Successfully connected to {test_model} at {base_url}!"}

            models_resp = await http_client.get(f"{base_url}/models", headers=headers)
            if models_resp.status_code < 400:
                return {"ok": True, "message": f"Connected to endpoint at {base_url} (model list active)."}

            return JSONResponse({
                "ok": False,
                "error": f"Server returned status {resp.status_code}: {resp.text[:200]}"
            }, status_code=400)
    except Exception as e:
        return JSONResponse({"ok": False, "error": f"Connection failed: {str(e)}"}, status_code=400)


class CaptionGenerateRequest(BaseModel):
    job_id: Optional[str] = None
    clip_index: Optional[int] = None
    start: Optional[float] = None
    end: Optional[float] = None
    transcript: Optional[str] = None
    clip_title: Optional[str] = None
    viral_hook: Optional[str] = None
    current_caption: Optional[str] = None
    provider: Optional[str] = None
    base_url: Optional[str] = None
    model: Optional[str] = None
    api_key: Optional[str] = None


def _extract_clip_transcript(
    job_id: Optional[str],
    start: Optional[float] = None,
    end: Optional[float] = None,
    clip_index: Optional[int] = None
) -> str:
    """Extract spoken dialogue segment from job metadata based on clip timestamps or clip index."""
    if not job_id:
        return ""
    out_dir = _get_output_dir()
    candidates = [
        os.path.join(out_dir, job_id),
        os.path.join(out_dir, f"saas_{job_id}"),
        os.path.join("output", job_id),
        os.path.join("output", f"saas_{job_id}"),
    ]
    job_dir = None
    for cand in candidates:
        if os.path.isdir(cand):
            job_dir = cand
            break
    if not job_dir:
        return ""

    meta_files = glob.glob(os.path.join(job_dir, "*_metadata.json"))
    if not meta_files:
        return ""

    try:
        with open(meta_files[0], "r", encoding="utf-8") as f:
            data = json.load(f)
    except Exception:
        return ""

    shorts = data.get("shorts") or []
    target_start = start
    target_end = end

    if (target_start is None or target_end is None) and clip_index is not None:
        if 0 <= clip_index < len(shorts):
            target_start = shorts[clip_index].get("start")
            target_end = shorts[clip_index].get("end")

    transcript_obj = data.get("transcript") or {}
    segments = []
    if isinstance(transcript_obj, dict):
        segments = transcript_obj.get("segments") or []

    if not segments:
        chk_path = os.path.join(job_dir, ".transcript_checkpoint.json")
        if os.path.exists(chk_path):
            try:
                with open(chk_path, "r", encoding="utf-8") as f:
                    chk_data = json.load(f)
                    if isinstance(chk_data, dict):
                        segments = chk_data.get("segments") or []
            except Exception:
                pass

    if segments and target_start is not None and target_end is not None:
        matched = []
        try:
            ts = float(target_start)
            te = float(target_end)
            for seg in segments:
                s_s = float(seg.get("start", 0))
                s_e = float(seg.get("end", 0))
                if s_e >= ts and s_s <= te:
                    txt = (seg.get("text") or "").strip()
                    if txt:
                        matched.append(txt)
            if matched:
                return " ".join(matched)
        except Exception:
            pass

    if isinstance(transcript_obj, dict) and transcript_obj.get("text"):
        return transcript_obj.get("text", "").strip()
    return ""


def _build_fallback_caption(req: CaptionGenerateRequest, resolved_transcript: str = "") -> str:
    title = re.sub(r'#\S+', '', req.clip_title or "Key Insight").strip()
    hook = re.sub(r'#\S+', '', req.viral_hook or "").strip()

    combined = f"{title} {req.current_caption or ''} {resolved_transcript or ''}".lower()
    if any(k in combined for k in ("sehat", "kencing", "ginjal", "darah", "medis", "dokter", "protein", "busa", "urin", "nyamuk", "kulit", "prurigo")):
        icon1, icon2 = "⚠️", "🩺"
        tags = ["#Kesehatan", "#EdukasiKesehatan", "#TipsSehat", "#FaktaKesehatan", "#Dokter", "#InfoMedis"]
    elif any(k in combined for k in ("uang", "bisnis", "karir", "finansial", "kerja", "saham", "cuan", "investasi")):
        icon1, icon2 = "💡", "📈"
        tags = ["#Bisnis", "#Finansial", "#EdukasiFinansial", "#Karir", "#TipsSukses", "#Cuan"]
    elif any(k in combined for k in ("tech", "ai", "coding", "software", "komputer", "aplikasi")):
        icon1, icon2 = "⚡", "💻"
        tags = ["#Tech", "#ArtificialIntelligence", "#Productivity", "#Innovation", "#Shorts", "#TipsTech"]
    else:
        icon1, icon2 = "💡", "✨"
        tags = ["#Shorts", "#Viral", "#Edukasi", "#Wawasan", "#Informasi", "#FaktaMenarik"]

    opening_hook = f"{icon1} {hook}" if hook else f"{icon1} {title}: simak faktanya!"

    if req.current_caption:
        base_insight = re.sub(r'#\S+', '', req.current_caption).strip()
        base_insight = re.sub(r'\s+', ' ', base_insight)
        if len(base_insight) > 110:
            base_insight = base_insight[:107] + "..."
        summary = f"{base_insight} {icon2}"
    elif resolved_transcript:
        words = resolved_transcript.split()
        sample = " ".join(words[:18])
        if not sample.endswith((".", "!", "?")):
            sample += "..."
        summary = f"{sample} {icon2}"
    else:
        summary = f"Simak fakta dan penjelasan penting seputar {title}. {icon2}"

    caption_lines = [
        opening_hook,
        summary,
        "",
        " ".join(tags[:5])
    ]
    raw_fallback = "\n".join(caption_lines).strip()
    return _trim_caption_to_limit(raw_fallback, max_chars=300)


def _trim_caption_to_limit(text: str, max_chars: int = 300) -> str:
    """Ensure social caption never exceeds max_chars while preserving clean layout and hashtags."""
    text = (text or "").strip()
    if not text or len(text) <= max_chars:
        return text

    tags = re.findall(r'#\w+', text)
    selected_tags = tags[:5] if tags else []
    tags_str = " ".join(selected_tags)

    body = re.sub(r'(?:^|\n)\s*(?:#\w+\s*)+$', '', text).strip()
    body = re.sub(r'#\w+\s*', '', body).strip()

    budget = max_chars - (len(tags_str) + 2 if tags_str else 0)
    if budget <= 30:
        return (text[:max_chars - 3] + "...").strip()

    if len(body) > budget:
        truncated = body[:budget].rstrip()
        last_punct = max(truncated.rfind('.'), truncated.rfind('!'), truncated.rfind('?'))
        if last_punct > budget // 2:
            body = truncated[:last_punct + 1].strip()
        else:
            last_space = truncated.rfind(' ')
            if last_space > 0:
                body = truncated[:last_space].rstrip(",;:-") + "..."
            else:
                body = truncated[:budget - 3] + "..."

    if tags_str:
        return f"{body}\n\n{tags_str}".strip()
    return body.strip()


@router.post("/api/caption/generate")
async def generate_caption_endpoint(req: CaptionGenerateRequest):
    """Generate high-converting social caption using registered LLM with tasteful emojis, compact spacing, and zero CTA."""
    base_url = (req.base_url or os.environ.get("LLM_BASE_URL") or os.environ.get("OPENAI_BASE_URL") or llm_backend.base_url() or "").strip().rstrip("/")
    api_key = (req.api_key or os.environ.get("LLM_API_KEY") or os.environ.get("OPENAI_API_KEY") or "").strip()
    model = (req.model or os.environ.get("LLM_MODEL") or llm_backend.model_name() or "gpt-5.6-sol").strip()
    groq_key = (os.environ.get("GROQ_API_KEY") or "").strip()

    explicit_provider = (req.provider or os.environ.get("LLM_PROVIDER") or "").strip().lower()
    if explicit_provider in ("openai", "ollama", "local", "openai-compatible"):
        provider = "openai"
    elif explicit_provider == "gemini":
        provider = "gemini" if not base_url else "openai"
    else:
        provider = "openai" if base_url else "gemini"

    is_docker = os.path.exists("/.dockerenv") or bool(os.environ.get("RUNNING_IN_DOCKER"))
    if is_docker and base_url:
        for local_host in ("localhost", "127.0.0.1"):
            if f"://{local_host}" in base_url:
                base_url = base_url.replace(f"://{local_host}", "://host.docker.internal")

    resolved_transcript = (req.transcript or "").strip()
    if not resolved_transcript and req.job_id:
        resolved_transcript = _extract_clip_transcript(req.job_id, req.start, req.end, req.clip_index)

    system_prompt = (
        "You are an elite short-form video copywriter for TikTok, Instagram Reels, and YouTube Shorts.\n"
        "Your task is to write a FRESH, SHORT, PUNCHY caption in natural Indonesian (Bahasa Indonesia) based on the video context.\n\n"
        "STRICT CHARACTER LIMIT (MAX 200 - 300 CHARACTERS TOTAL):\n"
        "- The ENTIRE caption (Hook + Insight + Hashtags) MUST be between 200 and 300 characters total. Do NOT exceed 300 characters under any circumstance.\n\n"
        "CREATIVE COPYWRITING RULES:\n"
        "1. Synthesize and write ORIGINAL, clever copy. Do NOT copy raw transcript speech words verbatim.\n"
        "2. Hook: 1 sharp, captivating line (max 8-10 words) with 1 relevant emoji (e.g. ⚠️, 🩺, 💡, 🦟, 🔍).\n"
        "3. Insight: 1-2 brief punchy sentences (15-22 words total) explaining the core insight or surprising fact + 1 emoji.\n"
        "4. ZERO CTA: Strictly omit any call-to-action like 'simpan dan bagikan', 'follow', 'share', etc.\n"
        "5. Spacing: Compact layout! Single newline between Hook and Insight, followed by exactly ONE blank line before the hashtags.\n"
        "6. Hashtags: 4 to 5 specific, highly relevant hashtags matching the topic (e.g. #prurigo #darahmanis #kulitsehat #faktakesehatan).\n\n"
        "CREATIVE VARIATION:\n"
        "- Generate a unique angle each time (e.g. mythbuster perspective, surprising medical fact, relatable situation, or curiosity gap).\n"
        "- Output clean plain text directly. No thinking blocks, no markdown quotes, no character count annotations."
    )

    clip_context = []
    if req.clip_title:
        clip_context.append(f"Title: {req.clip_title}")
    if req.viral_hook:
        clip_context.append(f"Original Hook: {req.viral_hook}")
    if resolved_transcript:
        clip_context.append(f"Spoken Dialogue: {resolved_transcript}")
    elif req.current_caption:
        clean_draft = re.sub(r'#\S+', '', req.current_caption).strip()
        clip_context.append(f"Topic Context: {clean_draft}")

    user_prompt = (
        "Video Clip Context:\n"
        + "\n".join(clip_context)
        + "\n\nWrite a FRESH, creative, and ultra-compact viral caption in Bahasa Indonesia now. "
        "STRICT LENGTH: Max 200-300 characters total. Hook (max 10 words) + 1-2 brief sentences insight + 4-5 hashtags. No CTA. Keep spacing tight."
    )

    raw_text = ""
    try:
        if provider == "gemini" and not base_url:
            gem_key = api_key or os.environ.get("GEMINI_API_KEY")
            if gem_key:
                from google import genai
                client = genai.Client(api_key=gem_key)
                resp = client.models.generate_content(
                    model=model or "gemini-2.5-flash",
                    contents=f"{system_prompt}\n\n{user_prompt}"
                )
                raw_text = resp.text or ""
        elif base_url:
            headers = {"Content-Type": "application/json"}
            if api_key:
                headers["Authorization"] = f"Bearer {api_key}"
            else:
                headers["Authorization"] = "Bearer ollama"

            import httpx
            async with httpx.AsyncClient(timeout=25.0) as http_client:
                payload = {
                    "model": model or "llama3.1:8b",
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt}
                    ],
                    "temperature": 0.85,
                    "max_tokens": 250,
                }
                resp = await http_client.post(f"{base_url}/chat/completions", json=payload, headers=headers)
                if resp.status_code < 400:
                    data = resp.json()
                    choices = data.get("choices") or []
                    if choices:
                        msg = choices[0].get("message") or {}
                        raw_text = msg.get("content") or choices[0].get("text") or ""
    except Exception as e:
        print(f"LLM caption generation attempt failed: {e}")

    if not raw_text and groq_key:
        try:
            import httpx
            headers = {"Content-Type": "application/json", "Authorization": f"Bearer {groq_key}"}
            payload = {
                "model": "qwen/qwen3.8-27b",
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt}
                ],
                "temperature": 0.85,
                "max_tokens": 250,
            }
            async with httpx.AsyncClient(timeout=15.0) as groq_client:
                resp = await groq_client.post("https://api.groq.com/openai/v1/chat/completions", json=payload, headers=headers)
                if resp.status_code < 400:
                    data = resp.json()
                    choices = data.get("choices") or []
                    if choices:
                        msg = choices[0].get("message") or {}
                        raw_text = msg.get("content") or choices[0].get("text") or ""
        except Exception as e:
            print(f"Groq caption generation attempt failed: {e}")

    if not raw_text:
        final_caption = _build_fallback_caption(req, resolved_transcript)
    else:
        cleaned = re.sub(r'<think>.*?</think>', '', raw_text, flags=re.DOTALL).strip()
        if cleaned.startswith("```") and cleaned.endswith("```"):
            cleaned = re.sub(r"^```[a-zA-Z]*\n?", "", cleaned)
            cleaned = re.sub(r"\n?```$", "", cleaned).strip()

        cleaned = re.sub(r'\n{3,}', '\n\n', cleaned)

        existing_tags = re.findall(r'#\w+', cleaned)
        if len(existing_tags) < 4:
            lower_ctx = f"{req.clip_title or ''} {resolved_transcript}".lower()
            if any(k in lower_ctx for k in ("sehat", "kencing", "ginjal", "darah", "medis", "dokter", "protein", "busa", "urin")):
                supplemental = ["#Kesehatan", "#EdukasiKesehatan", "#TipsSehat", "#FaktaKesehatan", "#Dokter"]
            elif any(k in lower_ctx for k in ("uang", "bisnis", "karir", "finansial", "kerja", "saham", "cuan", "investasi")):
                supplemental = ["#Bisnis", "#Finansial", "#EdukasiFinansial", "#Karir", "#TipsSukses"]
            elif any(k in lower_ctx for k in ("tech", "ai", "coding", "software", "komputer", "aplikasi")):
                supplemental = ["#Tech", "#ArtificialIntelligence", "#Productivity", "#Innovation", "#TipsTech"]
            else:
                supplemental = ["#Shorts", "#Viral", "#Edukasi", "#Wawasan", "#FaktaMenarik"]

            for tag in supplemental:
                if tag.lower() not in [t.lower() for t in existing_tags]:
                    existing_tags.append(tag)
                if len(existing_tags) >= 5:
                    break
            text_without_tags = re.sub(r'(?:^|\n)\s*(?:#\w+\s*)+$', '', cleaned).strip()
            cleaned = f"{text_without_tags}\n\n{' '.join(existing_tags[:5])}"

        final_caption = _trim_caption_to_limit(cleaned, max_chars=300)
        if not final_caption:
            final_caption = _build_fallback_caption(req, resolved_transcript)

    return {"ok": True, "caption": final_caption}


# --- Clip Editing, Transcript, EDL, Rerender, Scenes, Reframe ---

@router.post("/api/edit")
async def edit_clip(
    req: EditRequest,
    request: Request,
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    m = _app_mod()
    billing_on = _get_billing_enabled()
    out_dir = _get_output_dir()
    resolve_gem_fn = getattr(m, "resolve_gemini", resolve_gemini) if m else resolve_gemini
    reserve_fn = getattr(m, "reserve_managed_action", reserve_managed_action) if m else reserve_managed_action
    cld_cfg = getattr(m, "_cloud_config", _cloud_config) if m else _cloud_config
    mtr = getattr(m, "_metering", _metering) if m else _metering
    editor_cls = getattr(m, "VideoEditor", VideoEditor) if m else VideoEditor

    body_key = None if billing_on else req.api_key
    final_api_key = body_key or await resolve_gem_fn(request)

    if not final_api_key:
        raise gemini_missing_error()

    job = await _resolve_guard(request, job_guard).require_restored_job(req.job_id)
    if 'result' not in job or 'clips' not in job['result']:
        raise HTTPException(status_code=400, detail="Job result not available")

    edit_minutes = cld_cfg.MANAGED_ANALYSIS_MINUTES if (billing_on and cld_cfg) else 0
    reservation_id = None if body_key else await reserve_fn(
        request, edit_minutes, req.job_id, "edit")

    try:
        if req.input_filename:
            safe_name = os.path.basename(req.input_filename)
            input_path = os.path.join(out_dir, req.job_id, safe_name)
            filename = safe_name
        else:
            clip = job['result']['clips'][req.clip_index]
            filename = clip['video_url'].split('/')[-1]
            input_path = os.path.join(out_dir, req.job_id, filename)

        if not os.path.exists(input_path):
            raise HTTPException(status_code=404, detail=f"Video file not found: {input_path}")

        clean_name = _strip_burned_captions(os.path.join(out_dir, req.job_id), filename)
        had_captions = clean_name != filename
        if had_captions:
            filename = clean_name
            input_path = os.path.join(out_dir, req.job_id, clean_name)

        edited_filename = f"edited_{filename}"
        output_path = os.path.join(out_dir, req.job_id, edited_filename)

        def run_edit():
            editor = editor_cls(api_key=final_api_key)
            safe_filename = f"temp_input_{req.job_id}.mp4"
            safe_input_path = os.path.join(out_dir, req.job_id, safe_filename)
            shutil.copy(input_path, safe_input_path)

            try:
                vid_file = editor.upload_video(safe_input_path)

                import cv2
                cap = cv2.VideoCapture(safe_input_path)
                fps = cap.get(cv2.CAP_PROP_FPS)
                frame_count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
                width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
                height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
                duration = frame_count / fps if fps else 0
                cap.release()

                transcript = None
                try:
                    meta_files = glob.glob(os.path.join(out_dir, req.job_id, "*_metadata.json"))
                    if meta_files:
                        with open(meta_files[0], 'r') as f:
                            data = json.load(f)
                            transcript = data.get('transcript')
                except Exception as e:
                    print(f"⚠️ Could not load transcript for editing context: {e}")

                has_captions = ("subtitled_" in filename) or ("hook_" in filename) or ("hooked_" in filename)
                filter_data = editor.get_ffmpeg_filter(vid_file, duration, fps=fps, width=width, height=height, transcript=transcript, has_captions=has_captions)

                safe_output_path = os.path.join(out_dir, req.job_id, f"temp_output_{req.job_id}.mp4")
                editor.apply_edits(safe_input_path, safe_output_path, filter_data)

                if os.path.exists(safe_output_path):
                    shutil.move(safe_output_path, output_path)

                return filter_data
            finally:
                if os.path.exists(safe_input_path):
                    os.remove(safe_input_path)

        loop = asyncio.get_event_loop()
        plan = await loop.run_in_executor(None, run_edit)

        if had_captions:
            recap = await loop.run_in_executor(
                None, _reapply_captions, req.job_id, req.clip_index, output_path)
            if recap:
                edited_filename = os.path.basename(recap)

        new_video_url = f"/videos/{req.job_id}/{edited_filename}"

        if req.clip_index < len(job['result']['clips']):
            job['result']['clips'][req.clip_index]['video_url'] = new_video_url
        try:
            meta_files = glob.glob(os.path.join(out_dir, req.job_id, "*_metadata.json"))
            if meta_files:
                with open(meta_files[0], 'r') as f:
                    meta = json.load(f)
                shorts = meta.get('shorts', [])
                if req.clip_index < len(shorts):
                    shorts[req.clip_index]['video_url'] = new_video_url
                    meta['shorts'] = shorts
                    with open(meta_files[0], 'w') as f:
                        json.dump(meta, f, indent=4)
        except Exception as e:
            print(f"⚠️ Failed to update metadata.json: {e}")

        _archive_clip_edit_bg(req.job_id, req.clip_index, edited_filename)

        if reservation_id and mtr:
            await mtr.commit_reservation(reservation_id)
        return {
            "success": True,
            "new_video_url": new_video_url,
            "edit_plan": plan
        }

    except Exception as e:
        if reservation_id and mtr:
            await mtr.release_reservation(reservation_id)
        print(f"❌ Edit Error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/api/clip/{job_id}/{clip_index}/transcript")
async def get_clip_transcript(
    job_id: str,
    clip_index: int,
    request: Request,
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    """Return word-level captions for a specific clip, formatted for Remotion."""
    await _resolve_guard(request, job_guard).require_restored_job(job_id)
    out_dir = _get_output_dir()
    output_dir = os.path.join(out_dir, job_id)
    json_files = glob.glob(os.path.join(output_dir, "*_metadata.json"))

    if not json_files:
        raise HTTPException(status_code=404, detail="Metadata not found")

    with open(json_files[0], 'r') as f:
        data = json.load(f)

    transcript = data.get('transcript')
    if not transcript:
        raise HTTPException(status_code=400, detail="Transcript not found in metadata")

    clips = data.get('shorts', [])
    if not 0 <= clip_index < len(clips):
        raise HTTPException(status_code=404, detail="Clip not found")

    clip_data = clips[clip_index]

    recipe_segments = (clip_data.get('recipe') or {}).get('segments')
    if recipe_segments:
        transcript = recut.virtual_transcript(transcript, recipe_segments)
        clip_start, clip_end = 0.0, recut.total_duration(recipe_segments)
    else:
        clip_start = clip_data.get('start', 0)
        clip_end = clip_data.get('end', 0)

    from engine.subtitles import merge_continuation_words
    captions = []
    raw_words = [w for s in transcript.get('segments', []) for w in s.get('words', [])]
    for word_info in merge_continuation_words(raw_words):
        if word_info['end'] > clip_start and word_info['start'] < clip_end:
            text = " ".join(word_info.get('word', '').split())
            start_ms = round(max(0, word_info['start'] - clip_start) * 1000)
            end_ms = round((min(clip_end, word_info['end']) - clip_start) * 1000)
            if text and end_ms > start_ms:
                captions.append({"text": text, "startMs": start_ms, "endMs": end_ms})

    duration_sec = clip_end - clip_start

    return {
        "captions": captions,
        "durationSec": duration_sec,
        "language": transcript.get('language', 'en'),
    }


def _source_duration_seconds(path):
    """Probe a video's duration; None when it can't be read."""
    try:
        import cv2
        cap = cv2.VideoCapture(path)
        fps = cap.get(cv2.CAP_PROP_FPS)
        frames = cap.get(cv2.CAP_PROP_FRAME_COUNT)
        cap.release()
        if fps > 0 and frames > 0:
            return round(frames / fps, 3)
    except Exception:
        pass
    return None


def _clip_recipe_parts(clip):
    """(segments, canonical_range) for a clip — synthesized from the flat
    start/end for clips that were never recut."""
    recipe = clip.get('recipe') or {}
    fallback = {"start": float(clip.get('start', 0) or 0),
                "end": float(clip.get('end', 0) or 0)}
    segments = recipe.get('segments') or [dict(fallback)]
    canonical_range = recipe.get('canonical_range') or dict(fallback)
    return segments, canonical_range


@router.get("/api/clip/{job_id}/{clip_index}/edl")
async def get_clip_edl(
    job_id: str,
    clip_index: int,
    request: Request,
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    """The clip's editable recipe: which source segments it was cut from, the
    word timeline around them, and whether the source is still available for
    cuts outside the original range."""
    await _resolve_guard(request, job_guard).require_restored_job(job_id)

    out_dir = _get_output_dir()
    billing_on = _get_billing_enabled()
    m = _app_mod()
    src_dur_fn = getattr(m, "_source_duration_seconds", _source_duration_seconds) if m else _source_duration_seconds

    output_dir = os.path.join(out_dir, job_id)
    json_files = glob.glob(os.path.join(output_dir, "*_metadata.json"))
    if not json_files:
        raise HTTPException(status_code=404, detail="Metadata not found")
    with open(json_files[0], 'r') as f:
        data = json.load(f)

    clips = data.get('shorts', [])
    if clip_index < 0 or clip_index >= len(clips):
        raise HTTPException(status_code=404, detail="Clip not found")
    clip = clips[clip_index]

    segments, canonical_range = _clip_recipe_parts(clip)
    transcript = data.get('transcript') or {}
    words = recut.transcript_words(transcript)

    source_path = _locate_source(job_id)
    source_duration = src_dur_fn(source_path) if source_path else None
    duration_estimated = source_duration is None
    if duration_estimated:
        candidates = [canonical_range['end']] + [s['end'] for s in segments]
        if words:
            candidates.append(words[-1]['e'])
        source_duration = round(max(candidates), 3)

    words_out = [
        {"w": w["w"], "s": round(w["s"], 3), "e": round(w["e"], 3)}
        for w in words
    ]

    current_file = (clip.get('video_url') or '').split('/')[-1]
    if not current_file:
        base_name = os.path.basename(json_files[0]).replace('_metadata.json', '')
        current_file = _canonical_clip_file(output_dir, base_name, clip_index)

    total = recut.total_duration(segments)
    return {
        "job_id": job_id,
        "clip_index": clip_index,
        "title": clip.get('video_title_for_youtube_short') or '',
        "segments": segments,
        "framing": (clip.get('recipe') or {}).get('framing') or 'auto',
        "canonical_range": canonical_range,
        "duration": total,
        "current_file": current_file,
        "has_captions": bool(re.match(r'^subtitled_\d+_', current_file)),
        "words": words_out,
        "source": {
            "available": bool(source_path),
            "url": _signed_source_url(job_id) if source_path else None,
            "duration": source_duration,
            "duration_estimated": duration_estimated,
        },
        "limits": {
            "max_segments": recut.MAX_SEGMENTS,
            "min_segment_seconds": recut.MIN_SEGMENT_SECONDS,
            "max_total_seconds": recut.MAX_TOTAL_SECONDS,
        },
        "rerender_minutes": (max(1, math.ceil(total / 60.0))
                             if billing_on else 0),
    }


_FRAMING_STRATEGIES = {"auto": None, "full": "WIDE", "track": "TRACK"}
_rerender_locks: Dict[str, asyncio.Lock] = {}
_scenes_locks: Dict[str, asyncio.Lock] = {}


@router.post("/api/clip/rerender")
async def rerender_clip(
    req: RerenderRequest,
    request: Request,
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    """Re-render a clip from an edited EDL (the clip editor's save button)."""
    m = _app_mod()
    ent_fn = getattr(m, "require_managed_entitlement", require_managed_entitlement) if m else require_managed_entitlement
    await ent_fn(request)
    job = await _resolve_guard(request, job_guard).require_restored_job(req.job_id)

    lock = _rerender_locks.setdefault(req.job_id, asyncio.Lock())
    async with lock:
        return await _rerender_locked(req, request, job)


async def _rerender_locked(req: RerenderRequest, request: Request, job):
    out_dir = _get_output_dir()
    billing_on = _get_billing_enabled()
    m = _app_mod()
    src_dur_fn = getattr(m, "_source_duration_seconds", _source_duration_seconds) if m else _source_duration_seconds
    reserve_fn = getattr(m, "reserve_managed_action", reserve_managed_action) if m else reserve_managed_action
    mtr = getattr(m, "_metering", _metering) if m else _metering

    output_dir = os.path.join(out_dir, req.job_id)
    json_files = glob.glob(os.path.join(output_dir, "*_metadata.json"))
    if not json_files:
        raise HTTPException(status_code=404, detail="Metadata not found")
    with open(json_files[0], 'r') as f:
        data = json.load(f)

    clips = data.get('shorts', [])
    if req.clip_index < 0 or req.clip_index >= len(clips):
        raise HTTPException(status_code=404, detail="Clip not found")
    clip = clips[req.clip_index]
    transcript = data.get('transcript') or {}

    base_name = os.path.basename(json_files[0]).replace('_metadata.json', '')
    clean_name = f"{base_name}_clip_{req.clip_index + 1}.mp4"
    canonical_path = os.path.join(output_dir, clean_name)

    _, canonical_range = _clip_recipe_parts(clip)
    source_path = _locate_source(req.job_id)
    source_duration = src_dur_fn(source_path) if source_path else None

    framing = req.framing or (clip.get('recipe') or {}).get('framing') or 'auto'
    if framing not in _FRAMING_STRATEGIES:
        raise HTTPException(status_code=400,
                            detail="framing must be one of: auto, full, track")
    force_strategy = _FRAMING_STRATEGIES[framing]

    try:
        segments = recut.normalize_segments(
            [{"start": s.start, "end": s.end} for s in req.segments],
            source_duration)
        if req.snap_to_words:
            snap_bound = source_duration or max(s['end'] for s in segments)
            segments = recut.snap_segments(segments, transcript, snap_bound)
            if not source_path:
                segments = [
                    {"start": round(max(s['start'], canonical_range['start']), 3),
                     "end": round(min(s['end'], canonical_range['end']), 3)}
                    for s in segments]
            segments = recut.normalize_segments(segments, source_duration)
    except recut.RecutError as e:
        raise HTTPException(status_code=400, detail=str(e))

    fast = (force_strategy is None
            and os.path.exists(canonical_path)
            and recut.within_range(segments, canonical_range['start'],
                                   canonical_range['end']))
    if not fast and not source_path:
        raise HTTPException(
            status_code=409,
            detail=("The source video is no longer on the server; changing the "
                    "framing needs it." if force_strategy is not None else
                    "The source video is no longer on the server, so segments "
                    "must stay within the original clip range."))

    total = recut.total_duration(segments)
    rerender_minutes = (max(1, math.ceil(total / 60.0))
                        if billing_on else 0)
    reservation_id = await reserve_fn(
        request, rerender_minutes, req.job_id, "rerender")

    v_transcript = (recut.virtual_transcript(transcript, segments)
                    if req.reapply_captions else None)

    def run_recut():
        if fast:
            return recut.perform_recut(
                input_path=canonical_path,
                segments=recut.rebase_segments(
                    segments, canonical_range['start'], canonical_range['end']),
                output_dir=output_dir, clean_name=clean_name,
                reframe=False, captions_transcript=v_transcript)
        return recut.perform_recut(
            input_path=source_path, segments=segments,
            output_dir=output_dir, clean_name=clean_name,
            reframe=True, output_format=data.get('output_format', 'auto'),
            watermark=bool(job.get('watermark')),
            force_strategy=force_strategy,
            captions_transcript=v_transcript)

    try:
        loop = asyncio.get_event_loop()
        served_name, _clean_recut_name = await loop.run_in_executor(None, run_recut)

        new_video_url = f"/videos/{req.job_id}/{served_name}"
        new_recipe = {"v": 1, "segments": segments,
                      "canonical_range": canonical_range}
        if framing != 'auto':
            new_recipe["framing"] = framing
        new_start = min(s['start'] for s in segments)
        new_end = max(s['end'] for s in segments)

        updates = {'video_url': new_video_url, 'start': new_start,
                   'end': new_end, 'recipe': new_recipe,
                   'layout_ranges': layout_ranges.read(
                       os.path.join(output_dir, _clean_recut_name))}
        if clip.get('crop_overrides'):
            updates['crop_overrides'] = None
        clip.update(updates)
        data['shorts'] = clips
        with open(json_files[0], 'w') as f:
            json.dump(data, f, indent=2)
        mem_clips = (job.get('result') or {}).get('clips') or []
        if req.clip_index < len(mem_clips):
            mem_clips[req.clip_index].update(updates)

        _archive_clip_edit_bg(req.job_id, req.clip_index, served_name)
        if reservation_id and mtr:
            await mtr.commit_reservation(reservation_id)
        return {
            "success": True,
            "new_video_url": new_video_url,
            "recipe": new_recipe,
            "framing": framing,
            "start": new_start,
            "end": new_end,
            "duration": total,
            "render_path": "fast" if fast else "source",
        }
    except Exception as e:
        if reservation_id and mtr:
            await mtr.release_reservation(reservation_id)
        print(f"❌ Rerender Error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


def _clip_scene_workfile(source_path, segments, output_dir, token):
    """Cut the clip out of the source so scenes can be detected on it."""
    work_path = os.path.join(output_dir, f"scenes_{token}.mp4")
    recut.run_cut_concat(source_path, segments, work_path, output_dir)
    return work_path


@router.get("/api/clip/{job_id}/{clip_index}/scenes")
async def get_clip_scenes(
    job_id: str,
    clip_index: int,
    request: Request,
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    """Scenes of a clip, each with a SOURCE frame to frame it against."""
    m = _app_mod()
    ent_fn = getattr(m, "require_managed_entitlement", require_managed_entitlement) if m else require_managed_entitlement
    workfile_fn = getattr(m, "_clip_scene_workfile", _clip_scene_workfile) if m else _clip_scene_workfile
    out_dir = _get_output_dir()

    await ent_fn(request)
    await _resolve_guard(request, job_guard).require_restored_job(job_id)

    output_dir = os.path.join(out_dir, job_id)
    json_files = glob.glob(os.path.join(output_dir, "*_metadata.json"))
    if not json_files:
        raise HTTPException(status_code=404, detail="Metadata not found")
    with open(json_files[0], 'r') as f:
        data = json.load(f)

    clips = data.get('shorts', [])
    if clip_index < 0 or clip_index >= len(clips):
        raise HTTPException(status_code=404, detail="Clip not found")

    if data.get('output_format') == 'horizontal':
        raise HTTPException(
            status_code=400,
            detail="Horizontal clips keep the full frame; there is no crop to reframe.")

    clip = clips[clip_index]
    segments, _canonical_range = _clip_recipe_parts(clip)
    saved_overrides = clip.get('crop_overrides') or {}
    source_path = _locate_source(job_id)
    if not source_path:
        raise HTTPException(
            status_code=409,
            detail="The source video is no longer on the server, so the "
                   "framing of this clip can no longer be changed.")

    def build():
        import cv2
        import main as m_mod

        token = str(clip_index)
        work_token = f"{clip_index}_{uuid.uuid4().hex[:8]}"
        preview_name = f"temp_preview_{clip_index}.mp4"
        preview_path = os.path.join(output_dir, preview_name)
        work_path = workfile_fn(source_path, segments, output_dir, work_token)
        try:
            scenes, fps = m_mod.detect_scenes(work_path)
            fps = float(fps) or 30.0
            orig_w, orig_h = m_mod.get_video_resolution(work_path)

            cap = cv2.VideoCapture(work_path)
            if not scenes:
                total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)) or 1
                bounds = [(0, total)]
            else:
                bounds = [(s.get_frames(), e.get_frames()) for s, e in scenes]

            out = []
            for idx, (start_f, end_f) in enumerate(bounds):
                mid = (start_f + end_f) // 2
                cap.set(cv2.CAP_PROP_POS_FRAMES, mid)
                ok, frame = cap.read()
                thumb_name = f"temp_scene_{token}_{idx:03d}.jpg"
                suggested = 0.5
                suggested_y = 0.5
                if ok:
                    cv2.imwrite(os.path.join(output_dir, thumb_name), frame,
                                [int(cv2.IMWRITE_JPEG_QUALITY), 80])
                    try:
                        faces = m_mod.detect_face_candidates(frame)
                        if faces:
                            box = max(faces,
                                      key=lambda f: f['box'][2] * f['box'][3])['box']
                            suggested = min(1.0, max(0.0,
                                                     (box[0] + box[2] / 2) / orig_w))
                            suggested_y = min(1.0, max(0.0,
                                                       (box[1] + box[3] / 2) / orig_h))
                    except Exception:
                        pass
                else:
                    thumb_name = None

                out.append({
                    "index": idx,
                    "start": round(start_f / fps, 3),
                    "end": round(end_f / fps, 3),
                    "thumbnail_url": (f"/videos/{job_id}/{thumb_name}"
                                      if thumb_name else None),
                    "suggested_center": round(suggested, 4),
                    "suggested_center_y": round(suggested_y, 4),
                })
            cap.release()
            return orig_w, orig_h, out, preview_name
        finally:
            try:
                if os.path.exists(work_path):
                    subprocess.run(
                        ["ffmpeg", "-y", "-loglevel", "error", "-i", work_path,
                         "-vf", "scale=640:-2", "-c:v", "libx264", "-preset",
                         "veryfast", "-crf", "30", "-c:a", "aac", "-b:a", "96k",
                         "-movflags", "+faststart",
                         preview_path], check=True, timeout=600)
            except Exception as exc:
                print(f"Scene preview failed: {exc}")
            finally:
                if os.path.exists(work_path):
                    os.remove(work_path)

    lock = _scenes_locks.setdefault(job_id, asyncio.Lock())
    async with lock:
        try:
            loop = asyncio.get_event_loop()
            orig_w, orig_h, scenes_out, preview_name = await loop.run_in_executor(None, build)
        except Exception as e:
            print(f"Scene listing error: {e}")
            raise HTTPException(status_code=500, detail=str(e))

    aspect = 1.0 if data.get('output_format') == 'square' else 9.0 / 16.0
    crop_w = min(orig_w, orig_h * aspect)
    return {
        "job_id": job_id,
        "clip_index": clip_index,
        "source_width": orig_w,
        "source_height": orig_h,
        "crop_width_fraction": round(crop_w / orig_w, 4),
        "preview_url": f"/videos/{job_id}/{preview_name}",
        "saved_overrides": saved_overrides,
        "scenes": scenes_out,
    }


@router.post("/api/clip/reframe")
async def reframe_clip(
    req: ReframeRequest,
    request: Request,
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    """Re-render a clip with hand-framed scenes, leaving its cut untouched."""
    m = _app_mod()
    ent_fn = getattr(m, "require_managed_entitlement", require_managed_entitlement) if m else require_managed_entitlement
    await ent_fn(request)
    job = await _resolve_guard(request, job_guard).require_restored_job(req.job_id)

    def _fraction(v):
        return min(1.0, max(0.0, float(v)))

    overrides = {}
    for key, value in (req.crop_overrides or {}).items():
        try:
            idx = int(key)
            if isinstance(value, dict):
                def _half(h):
                    if isinstance(h, dict):
                        return {"x": _fraction(h["x"]), "y": _fraction(h.get("y", 0.5))}
                    return {"x": _fraction(h), "y": 0.5}
                overrides[idx] = {"top": _half(value["top"]),
                                  "bottom": _half(value["bottom"])}
            else:
                overrides[idx] = _fraction(value)
        except (KeyError, TypeError, ValueError):
            continue
    if not overrides:
        raise HTTPException(status_code=400,
                            detail="No scene framing was provided.")

    lock = _rerender_locks.setdefault(req.job_id, asyncio.Lock())
    async with lock:
        return await _reframe_locked(req, request, job, overrides)


async def _reframe_locked(req: ReframeRequest, request: Request, job, overrides):
    out_dir = _get_output_dir()
    billing_on = _get_billing_enabled()
    m = _app_mod()
    reserve_fn = getattr(m, "reserve_managed_action", reserve_managed_action) if m else reserve_managed_action
    mtr = getattr(m, "_metering", _metering) if m else _metering

    output_dir = os.path.join(out_dir, req.job_id)
    json_files = glob.glob(os.path.join(output_dir, "*_metadata.json"))
    if not json_files:
        raise HTTPException(status_code=404, detail="Metadata not found")
    with open(json_files[0], 'r') as f:
        data = json.load(f)

    clips = data.get('shorts', [])
    if req.clip_index < 0 or req.clip_index >= len(clips):
        raise HTTPException(status_code=404, detail="Clip not found")
    clip = clips[req.clip_index]

    if data.get('output_format') == 'horizontal':
        raise HTTPException(
            status_code=400,
            detail="Horizontal clips keep the full frame; there is no crop to reframe.")

    segments, canonical_range = _clip_recipe_parts(clip)
    source_path = _locate_source(req.job_id)
    if not source_path:
        raise HTTPException(
            status_code=409,
            detail="The source video is no longer on the server, so the "
                   "framing of this clip can no longer be changed.")

    framing = (clip.get('recipe') or {}).get('framing') or 'auto'
    force_strategy = _FRAMING_STRATEGIES.get(framing)

    total = recut.total_duration(segments)
    rerender_minutes = (max(1, math.ceil(total / 60.0))
                        if billing_on else 0)
    reservation_id = await reserve_fn(
        request, rerender_minutes, req.job_id, "reframe")

    v_transcript = (recut.virtual_transcript(data.get('transcript') or {}, segments)
                    if req.reapply_captions else None)

    base_name = os.path.basename(json_files[0]).replace('_metadata.json', '')
    clean_name = f"{base_name}_clip_{req.clip_index + 1}.mp4"

    def run():
        return recut.perform_recut(
            input_path=source_path, segments=segments,
            output_dir=output_dir, clean_name=clean_name,
            reframe=True, output_format=data.get('output_format', 'auto'),
            watermark=bool(job.get('watermark')),
            force_strategy=force_strategy,
            crop_overrides=overrides,
            captions_transcript=v_transcript)

    try:
        loop = asyncio.get_event_loop()
        served_name, _clean = await loop.run_in_executor(None, run)

        new_video_url = f"/videos/{req.job_id}/{served_name}"
        new_recipe = {"v": 1, "segments": segments,
                      "canonical_range": canonical_range}
        if framing != 'auto':
            new_recipe["framing"] = framing
        updates = {
            'video_url': new_video_url,
            'recipe': new_recipe,
            'crop_overrides': {str(k): v for k, v in overrides.items()},
            'layout_ranges': layout_ranges.read(os.path.join(output_dir, _clean)),
        }
        clip.update(updates)
        data['shorts'] = clips
        with open(json_files[0], 'w') as f:
            json.dump(data, f, indent=2)
        mem_clips = (job.get('result') or {}).get('clips') or []
        if req.clip_index < len(mem_clips):
            mem_clips[req.clip_index].update(updates)

        _archive_clip_edit_bg(req.job_id, req.clip_index, served_name)
        if reservation_id and mtr:
            await mtr.commit_reservation(reservation_id)
        return {
            "success": True,
            "new_video_url": new_video_url,
            "recipe": new_recipe,
            "start": min(s['start'] for s in segments),
            "end": max(s['end'] for s in segments),
            "framed_scenes": sorted(overrides),
        }
    except Exception as e:
        if reservation_id and mtr:
            await mtr.release_reservation(reservation_id)
        print(f"Reframe Error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


# --- Remotion Render Proxy, Effects, Hook, Translate ---

RENDER_SERVICE_URL = os.getenv("RENDER_SERVICE_URL", os.getenv("REMOTION_RENDERER_URL", "http://renderer:3100"))
REMOTION_RENDERER_URL = RENDER_SERVICE_URL


def _get_render_service_url() -> str:
    m = _app_mod()
    if m is not None:
        r_url = getattr(m, "RENDER_SERVICE_URL", RENDER_SERVICE_URL)
        if r_url != RENDER_SERVICE_URL:
            return r_url
        rem_url = getattr(m, "REMOTION_RENDERER_URL", REMOTION_RENDERER_URL)
        if rem_url != REMOTION_RENDERER_URL:
            return rem_url
    return RENDER_SERVICE_URL


@router.post("/api/render")
async def proxy_render(request: Request):
    """Proxy render requests to the Node.js Remotion render service."""
    m = _app_mod()
    ent_fn = getattr(m, "require_managed_entitlement", require_managed_entitlement) if m else require_managed_entitlement
    reserve_fn = getattr(m, "reserve_managed_action", reserve_managed_action) if m else reserve_managed_action
    cld_cfg = getattr(m, "_cloud_config", _cloud_config) if m else _cloud_config
    mtr = getattr(m, "_metering", _metering) if m else _metering
    billing_on = _get_billing_enabled()
    service_url = _get_render_service_url()

    await ent_fn(request)
    import httpx
    body = await request.json()
    render_minutes = cld_cfg.RENDER_MINUTES if (billing_on and cld_cfg) else 0
    reservation_id = await reserve_fn(
        request, render_minutes, str(uuid.uuid4()), "render")
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(f"{service_url}/render", json=body)
        result = resp.json()
        if reservation_id and mtr:
            await mtr.commit_reservation(reservation_id)
        return result
    except Exception as e:
        if reservation_id and mtr:
            await mtr.release_reservation(reservation_id)
        raise HTTPException(status_code=502, detail=f"Render service unavailable: {e}")


@router.get("/api/render/{render_id}")
async def proxy_render_status(render_id: str):
    """Proxy render status polling to the Node.js Remotion render service."""
    service_url = _get_render_service_url()
    import httpx
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.get(f"{service_url}/render/{render_id}")
            return resp.json()
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Render service unavailable: {e}")


@router.post("/api/effects/generate")
async def generate_effects_config(
    req: EffectsGenerateRequest,
    request: Request,
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    """Generate structured EffectsConfig JSON for Remotion rendering via Gemini AI."""
    m = _app_mod()
    out_dir = _get_output_dir()
    billing_on = _get_billing_enabled()
    resolve_gem_fn = getattr(m, "resolve_gemini", resolve_gemini) if m else resolve_gemini
    reserve_fn = getattr(m, "reserve_managed_action", reserve_managed_action) if m else reserve_managed_action
    cld_cfg = getattr(m, "_cloud_config", _cloud_config) if m else _cloud_config
    mtr = getattr(m, "_metering", _metering) if m else _metering
    editor_cls = getattr(m, "VideoEditor", VideoEditor) if m else VideoEditor

    final_api_key = await resolve_gem_fn(request)
    if not final_api_key:
        raise gemini_missing_error()

    job = await _resolve_guard(request, job_guard).require_restored_job(req.job_id)
    if 'result' not in job or 'clips' not in job['result']:
        raise HTTPException(status_code=400, detail="Job result not available")

    fx_minutes = cld_cfg.MANAGED_ANALYSIS_MINUTES if (billing_on and cld_cfg) else 0
    reservation_id = await reserve_fn(request, fx_minutes, req.job_id, "effects")

    try:
        if req.input_filename:
            safe_name = os.path.basename(req.input_filename)
            input_path = os.path.join(out_dir, req.job_id, safe_name)
        else:
            clip = job['result']['clips'][req.clip_index]
            filename = clip['video_url'].split('/')[-1]
            input_path = os.path.join(out_dir, req.job_id, filename)

        if not os.path.exists(input_path):
            raise HTTPException(status_code=404, detail=f"Video file not found: {input_path}")

        def run_effects_generation():
            editor = editor_cls(api_key=final_api_key)
            safe_filename = f"temp_effects_{req.job_id}.mp4"
            safe_input_path = os.path.join(out_dir, req.job_id, safe_filename)
            shutil.copy(input_path, safe_input_path)

            try:
                vid_file = editor.upload_video(safe_input_path)

                probe_cmd = [
                    'ffprobe', '-v', 'error',
                    '-select_streams', 'v:0',
                    '-show_entries', 'stream=width,height,r_frame_rate,duration',
                    '-show_entries', 'format=duration',
                    '-of', 'json',
                    safe_input_path
                ]
                probe_result = subprocess.check_output(probe_cmd).decode().strip()
                probe_data = json.loads(probe_result)

                stream = probe_data.get('streams', [{}])[0]
                width = int(stream.get('width', 1080))
                height = int(stream.get('height', 1920))

                r_frame_rate = stream.get('r_frame_rate', '30/1')
                num, den = r_frame_rate.split('/')
                fps = round(int(num) / int(den), 2)

                duration = float(stream.get('duration', 0))
                if duration == 0:
                    duration = float(probe_data.get('format', {}).get('duration', 0))

                transcript = None
                try:
                    meta_files = glob.glob(os.path.join(out_dir, req.job_id, "*_metadata.json"))
                    if meta_files:
                        with open(meta_files[0], 'r') as f:
                            data = json.load(f)
                            transcript = data.get('transcript')
                except Exception as e:
                    print(f"⚠️ Could not load transcript for effects config: {e}")

                effects_config = editor.get_effects_config(
                    vid_file, duration, fps=fps, width=width, height=height, transcript=transcript
                )

                return effects_config
            finally:
                if os.path.exists(safe_input_path):
                    os.remove(safe_input_path)

        loop = asyncio.get_event_loop()
        effects_config = await loop.run_in_executor(None, run_effects_generation)

        if effects_config is None:
            raise HTTPException(status_code=500, detail="Failed to generate effects config from Gemini")

        if reservation_id and mtr:
            await mtr.commit_reservation(reservation_id)
        return {"effects": effects_config}

    except HTTPException:
        if reservation_id and mtr:
            await mtr.release_reservation(reservation_id)
        raise
    except Exception as e:
        if reservation_id and mtr:
            await mtr.release_reservation(reservation_id)
        print(f"❌ Effects Generation Error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/api/hook")
async def add_hook(
    req: HookRequest,
    request: Request,
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    m = _app_mod()
    out_dir = _get_output_dir()
    billing_on = _get_billing_enabled()
    ent_fn = getattr(m, "require_managed_entitlement", require_managed_entitlement) if m else require_managed_entitlement
    reserve_fn = getattr(m, "reserve_managed_action", reserve_managed_action) if m else reserve_managed_action
    cld_cfg = getattr(m, "_cloud_config", _cloud_config) if m else _cloud_config
    mtr = getattr(m, "_metering", _metering) if m else _metering
    hook_fn = getattr(m, "add_hook_to_video", add_hook_to_video) if m else add_hook_to_video

    await ent_fn(request)
    job = await _resolve_guard(request, job_guard).require_restored_job(req.job_id)
    output_dir = os.path.join(out_dir, req.job_id)
    json_files = glob.glob(os.path.join(output_dir, "*_metadata.json"))

    if not json_files:
        raise HTTPException(status_code=404, detail="Metadata not found")

    with open(json_files[0], 'r') as f:
        data = json.load(f)

    clips = data.get('shorts', [])
    if req.clip_index >= len(clips):
        raise HTTPException(status_code=404, detail="Clip not found")

    clip_data = clips[req.clip_index]

    if req.input_filename:
        filename = os.path.basename(req.input_filename)
    else:
        filename = clip_data.get('video_url', '').split('/')[-1]
        if not filename:
            base_name = os.path.basename(json_files[0]).replace('_metadata.json', '')
            filename = f"{base_name}_clip_{req.clip_index+1}.mp4"

    input_path = os.path.join(output_dir, filename)
    if not os.path.exists(input_path):
        raise HTTPException(status_code=404, detail=f"Video file not found: {input_path}")

    if not req.remove and not (req.text or "").strip():
        raise HTTPException(status_code=400, detail="Hook text is required")

    clean_name = _strip_burned_captions(output_dir, filename)
    had_captions = clean_name != filename
    clean_name = _strip_burned_hook(output_dir, clean_name)
    filename = clean_name
    input_path = os.path.join(output_dir, clean_name)

    if req.remove:
        output_filename = filename
        output_path = input_path
        reservation_id = None
    else:
        output_filename = f"hooked_{int(time.time())}_{filename}"
        output_path = os.path.join(output_dir, output_filename)

        size_map = {"S": 0.8, "M": 1.0, "L": 1.3}
        font_scale = size_map.get(req.size, 1.0)

        hook_minutes = cld_cfg.HOOK_MINUTES if (billing_on and cld_cfg) else 0
        reservation_id = await reserve_fn(
            request, hook_minutes, req.job_id, "hook")

        try:
            def run_hook():
                hook_fn(input_path, req.text, output_path, position=req.position, font_scale=font_scale, duration=req.duration_seconds, style=req.style)

            loop = asyncio.get_event_loop()
            await loop.run_in_executor(None, run_hook)

        except Exception as e:
            print(f"❌ Hook Error: {e}")
            if reservation_id and mtr:
                await mtr.release_reservation(reservation_id)
            raise HTTPException(status_code=500, detail=str(e))

        if reservation_id and mtr:
            await mtr.commit_reservation(reservation_id)

    if had_captions:
        recap = await asyncio.get_event_loop().run_in_executor(
            None, _reapply_captions, req.job_id, req.clip_index, output_path)
        if recap:
            output_filename = os.path.basename(recap)

    if req.remove:
        clip_data.pop('auto_hook', None)
    else:
        clip_data['auto_hook'] = {
            "text": req.text, "style": req.style, "position": req.position,
            "duration_seconds": req.duration_seconds,
        }

    if req.clip_index < len(job['result']['clips']):
        mem_clip = job['result']['clips'][req.clip_index]
        mem_clip['video_url'] = f"/videos/{req.job_id}/{output_filename}"
        if req.remove:
            mem_clip.pop('auto_hook', None)
        else:
            mem_clip['auto_hook'] = clip_data['auto_hook']

    try:
        if req.clip_index < len(clips):
            clips[req.clip_index]['video_url'] = f"/videos/{req.job_id}/{output_filename}"
            data['shorts'] = clips
            with open(json_files[0], 'w') as f:
                json.dump(data, f, indent=4)
                print(f"✅ Metadata updated with hook video for clip {req.clip_index}")
    except Exception as e:
        print(f"⚠️ Failed to update metadata.json: {e}")

    _archive_clip_edit_bg(req.job_id, req.clip_index, output_filename)

    return {
        "success": True,
        "new_video_url": f"/videos/{req.job_id}/{output_filename}",
        "burned_hook": None if req.remove else clip_data['auto_hook'],
    }


@router.get("/api/translate/languages")
async def get_languages():
    """Return supported languages for translation."""
    m = _app_mod()
    langs_fn = getattr(m, "get_supported_languages", get_supported_languages) if m else get_supported_languages
    return {"languages": langs_fn()}


@router.post("/api/translate")
async def translate_clip(
    req: TranslateRequest,
    request: Request,
    x_elevenlabs_key: Optional[str] = Header(None, alias="X-ElevenLabs-Key"),
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    """Translate a video clip to a different language using ElevenLabs dubbing."""
    if not x_elevenlabs_key:
        raise HTTPException(status_code=400, detail="Missing X-ElevenLabs-Key header")

    m = _app_mod()
    out_dir = _get_output_dir()
    translate_fn = getattr(m, "translate_video", translate_video) if m else translate_video

    job = await _resolve_guard(request, job_guard).require_restored_job(req.job_id)
    output_dir = os.path.join(out_dir, req.job_id)
    json_files = glob.glob(os.path.join(output_dir, "*_metadata.json"))

    if not json_files:
        raise HTTPException(status_code=404, detail="Metadata not found")

    with open(json_files[0], 'r') as f:
        data = json.load(f)

    clips = data.get('shorts', [])
    if req.clip_index >= len(clips):
        raise HTTPException(status_code=404, detail="Clip not found")

    clip_data = clips[req.clip_index]

    if req.input_filename:
        filename = os.path.basename(req.input_filename)
    else:
        filename = clip_data.get('video_url', '').split('/')[-1]
        if not filename:
            base_name = os.path.basename(json_files[0]).replace('_metadata.json', '')
            filename = f"{base_name}_clip_{req.clip_index+1}.mp4"

    input_path = os.path.join(output_dir, filename)
    if not os.path.exists(input_path):
        raise HTTPException(status_code=404, detail=f"Video file not found: {input_path}")

    base, ext = os.path.splitext(filename)
    output_filename = f"translated_{req.target_language}_{base}{ext}"
    output_path = os.path.join(output_dir, output_filename)

    try:
        def run_translate():
            return translate_fn(
                video_path=input_path,
                output_path=output_path,
                target_language=req.target_language,
                api_key=x_elevenlabs_key,
                source_language=req.source_language,
            )

        loop = asyncio.get_event_loop()
        await loop.run_in_executor(None, run_translate)

    except Exception as e:
        print(f"❌ Translation Error: {e}")
        raise HTTPException(status_code=500, detail=str(e))

    from pipeline.ffmpeg_utils import mark_ai_generated
    await loop.run_in_executor(
        None, lambda: mark_ai_generated(output_path, "AI voice dubbing"))

    if req.clip_index < len(job['result']['clips']):
        job['result']['clips'][req.clip_index]['video_url'] = f"/videos/{req.job_id}/{output_filename}"

    try:
        if req.clip_index < len(clips):
            clips[req.clip_index]['video_url'] = f"/videos/{req.job_id}/{output_filename}"
            data['shorts'] = clips
            with open(json_files[0], 'w') as f:
                json.dump(data, f, indent=4)
                print(f"✅ Metadata updated with translated video for clip {req.clip_index}")
    except Exception as e:
        print(f"⚠️ Failed to update metadata.json: {e}")

    _archive_clip_edit_bg(req.job_id, req.clip_index, output_filename)

    return {
        "success": True,
        "new_video_url": f"/videos/{req.job_id}/{output_filename}"
    }
