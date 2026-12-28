"""Explainer Studio runner: script -> QA -> audio -> render -> final.mp4."""

import asyncio
import html as html_lib
import json
import os
import re
import subprocess
import sys
import time
import uuid
from typing import Any, Dict, List, Optional, Tuple

import httpx

backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from core.config import OUTPUT_DIR

REPO_ROOT = os.path.abspath(os.path.join(backend_dir, ".."))
CATALOG_CACHE: Dict[str, Any] = {"mtime": 0.0, "data": None}
ACTIVE_PROCS: Dict[str, subprocess.Popen] = {}
CANCEL_EVENTS: Dict[str, asyncio.Event] = {}

PHASES = [
    ("script", "1. Script"),
    ("qa", "2. QA Check"),
    ("audio", "3. Audio & TTS"),
    ("render", "4. 3D/Canvas Render"),
    ("mux", "5. Final MP4"),
]
VOICE_OFFSET = 0.25


def _probe_media_duration(path: str) -> float:
    if not path or not os.path.isfile(path):
        return 0.0
    try:
        out = subprocess.check_output(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration",
             "-of", "default=noprint_wrappers=1:nokey=1", path],
            text=True, timeout=15,
        ).strip()
        return float(out)
    except Exception:
        return 0.0


def load_audio_timing(captions_json: str, voice_wav: str) -> Tuple[Dict[str, Any], float]:
    """Read the TTS alignment JSON and the real voice duration."""
    data: Dict[str, Any] = {}
    if captions_json and os.path.isfile(captions_json):
        try:
            with open(captions_json, "r", encoding="utf-8") as f:
                data = json.load(f) or {}
        except Exception:
            data = {}
    duration = 0.0
    try:
        duration = float(data.get("duration") or 0.0)
    except (TypeError, ValueError):
        duration = 0.0
    if duration <= 0:
        duration = _probe_media_duration(voice_wav)
    return data, duration


def build_scene_timeline(
    scenes: List[Dict[str, str]],
    captions: Dict[str, Any],
    audio_duration: float,
    voice_offset: float = VOICE_OFFSET,
) -> Tuple[List[Dict[str, Any]], float, List[Dict[str, Any]]]:
    """Align scene boundaries and captions to the real spoken audio timing."""
    audio_duration = max(1.0, float(audio_duration or 0.0))
    words = captions.get("words") if isinstance(captions, dict) else None
    cues = captions.get("cues") if isinstance(captions, dict) else None
    words = words if isinstance(words, list) and len(words) >= 2 else []
    cues = cues if isinstance(cues, list) else []

    weights = [max(1, len(str(s.get("voiceover") or s.get("text") or "").split())) for s in scenes]
    total_weight = max(1, sum(weights))
    audio_end = voice_offset + audio_duration
    boundaries = [0.0]
    cumulative = 0
    for i in range(1, len(scenes)):
        cumulative += weights[i - 1]
        frac = cumulative / total_weight
        if words:
            wi = min(len(words) - 1, max(0, int(round(cumulative * len(words) / total_weight))))
            t = voice_offset + float(words[wi].get("start", 0.0) or 0.0)
        elif cues:
            ci = min(len(cues) - 1, max(0, int(round(frac * len(cues)))))
            t = voice_offset + float(cues[ci].get("start", 0.0) or 0.0)
        else:
            t = voice_offset + frac * audio_duration
        prev = boundaries[-1]
        t = max(prev + 0.6, min(audio_end - 0.2, t))
        boundaries.append(round(t, 3))
    boundaries.append(round(audio_end + 0.5, 3))

    timed: List[Dict[str, Any]] = []
    for i, scene in enumerate(scenes):
        item = dict(scene)
        item["start"] = round(boundaries[i], 2)
        item["end"] = round(boundaries[i + 1], 2)
        timed.append(item)

    caption_list: List[Dict[str, Any]] = []
    for cue in cues:
        try:
            c_start = float(cue.get("start", 0.0) or 0.0) + voice_offset
            c_end = float(cue.get("end", c_start) or c_start) + voice_offset
            text = str(cue.get("text") or "").strip()
        except (TypeError, ValueError):
            continue
        if not text or c_end <= c_start:
            continue
        # Clip cue cleanly inside scene boundaries so a subtitle never bleeds across two scenes.
        cue_words = text.split()
        total_dur = max(0.001, c_end - c_start)
        overlaps = [
            sc for sc in timed
            if sc["end"] > c_start + 0.01 and sc["start"] < c_end - 0.01
        ]
        if len(overlaps) <= 1 or len(cue_words) < 2:
            caption_list.append({"start": round(c_start, 3), "end": round(c_end, 3), "text": text[:120]})
            continue
        for sc in overlaps:
            seg_start = max(c_start, sc["start"])
            seg_end = min(c_end, sc["end"])
            if seg_end <= seg_start + 0.05:
                continue
            w0 = int(round(((seg_start - c_start) / total_dur) * len(cue_words)))
            w1 = int(round(((seg_end - c_start) / total_dur) * len(cue_words)))
            w0 = max(0, min(len(cue_words), w0))
            w1 = max(w0, min(len(cue_words), w1))
            seg_text = " ".join(cue_words[w0:w1]).strip()
            if seg_text:
                caption_list.append({"start": round(seg_start, 3), "end": round(seg_end, 3), "text": seg_text[:120]})

    video_duration = round(audio_end + 0.7, 2)
    return timed, video_duration, caption_list


def resolve_reference_url(url: str) -> Dict[str, Any]:
    """Resolve a GitHub repo or website URL through core/repo-ingest.mjs."""
    clean = (url or "").strip()
    if not clean:
        return {}
    result: Dict[str, Any] = {"url": clean, "ingest": {}, "excerpt": ""}
    engine = engine_dir()
    node = _find_node()
    script = (
        "import { resolveRepoOrUrlPayload } from './core/repo-ingest.mjs';\n"
        f"const url = {json.dumps(clean)};\n"
        "const payload = await resolveRepoOrUrlPayload(url);\n"
        "console.log(JSON.stringify(payload || {}));\n"
    )
    try:
        proc = subprocess.run(
            [node, "--input-type=module", "-e", script],
            cwd=engine,
            capture_output=True,
            text=True,
            timeout=25,
            env={**os.environ},
        )
        if proc.returncode == 0 and (proc.stdout or "").strip():
            lines = [ln for ln in proc.stdout.strip().splitlines() if ln.strip()]
            result["ingest"] = json.loads(lines[-1])
    except Exception:
        result["ingest"] = {}

    excerpt = ""
    try:
        ingest = result.get("ingest") or {}
        full_name = str(ingest.get("fullName") or "")
        raw_urls = []
        if clean.startswith("https://github.com/") and full_name and "/" in full_name:
            raw_urls = [
                f"https://raw.githubusercontent.com/{full_name}/main/README.md",
                f"https://raw.githubusercontent.com/{full_name}/master/README.md",
            ]
        fetch_urls = raw_urls + [clean]
        for fetch_url in fetch_urls:
            try:
                resp = httpx.get(
                    fetch_url,
                    headers={"User-Agent": "Mozilla/5.0 (compatible; ShortsCraftExplainer/1.0)"},
                    timeout=10.0,
                    follow_redirects=True,
                )
                if resp.status_code >= 400 or not resp.text:
                    continue
                text = resp.text
                if "<html" in text[:2000].lower() or "<!doctype" in text[:200].lower():
                    text = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", text, flags=re.IGNORECASE | re.DOTALL)
                    text = re.sub(r"<[^>]+>", " ", text)
                    text = html_lib.unescape(text)
                text = re.sub(r"\s+", " ", text).strip()
                if len(text) >= 40:
                    excerpt = text[:4000]
                    break
            except Exception:
                continue
    except Exception:
        excerpt = ""
    result["excerpt"] = excerpt
    return result


def _reference_prompt_block(reference: Dict[str, Any]) -> str:
    if not reference:
        return ""
    ingest = reference.get("ingest") or {}
    lines = [f"Reference URL: {reference.get('url', '')}"]
    if ingest:
        for key in ("fullName", "tagline", "language", "license", "version", "installCmd"):
            val = ingest.get(key)
            if val:
                lines.append(f"- {key}: {val}")
    excerpt = str(reference.get("excerpt") or "").strip()
    if excerpt:
        lines.append("--- Reference content excerpt ---")
        lines.append(excerpt)
    return "\n".join(lines)


def engine_dir() -> str:
    env_dir = os.environ.get("EXPLAINER_ENGINE_DIR", "").strip()
    return env_dir if env_dir else os.path.join(REPO_ROOT, "explainer-engine")


def catalog_path() -> str:
    return os.path.join(engine_dir(), "styles", "catalog.json")


def load_catalog() -> Dict[str, Any]:
    path = catalog_path()
    if not os.path.isfile(path):
        return {"total": 0, "categories": [], "styles": []}
    mtime = os.path.getmtime(path)
    if CATALOG_CACHE["data"] is None or CATALOG_CACHE["mtime"] != mtime:
        try:
            with open(path, "r", encoding="utf-8") as f:
                CATALOG_CACHE["data"] = json.load(f)
            CATALOG_CACHE["mtime"] = mtime
        except Exception:
            return {"total": 0, "categories": [], "styles": []}
    return CATALOG_CACHE["data"]


def get_style(style_id: str) -> Optional[Dict[str, Any]]:
    for entry in load_catalog().get("styles", []):
        if entry.get("id") == style_id:
            return entry
    return None


def list_styles(category: str = "", q: str = "", engine: str = "") -> Dict[str, Any]:
    catalog = load_catalog()
    styles = catalog.get("styles", [])
    cat = (category or "").strip().lower()
    query = (q or "").strip().lower()
    eng = (engine or "").strip().lower()
    filtered = []
    for style in styles:
        if cat and str(style.get("category", "")).lower() != cat:
            continue
        if eng and str(style.get("engine", "")).lower() != eng:
            continue
        if query:
            blob = " ".join([
                str(style.get("id", "")),
                str(style.get("name", "")),
                str(style.get("description", "")),
                " ".join(style.get("tags", []) or []),
            ]).lower()
            if query not in blob:
                continue
        filtered.append(style)
    return {
        "total": len(filtered),
        "categories": catalog.get("categories", []),
        "styles": filtered,
    }


def _find_node() -> str:
    return os.environ.get("NODE_BIN", "node")


def _remotion_chrome() -> Optional[str]:
    eng = engine_dir()
    candidates = [
        os.path.join(REPO_ROOT, "remotion", "node_modules", ".remotion"),
        os.path.join(REPO_ROOT, "render-service", "node_modules", ".remotion"),
        os.path.join(engine_dir(), "node_modules", ".remotion"),
    ]
    for root in candidates:
        base = os.path.join(root, "chrome-headless-shell")
        if not os.path.isdir(base):
            continue
        for platform in ("linux64", "win64", "mac-arm64", "mac-x64"):
            exe = "chrome-headless-shell.exe" if platform == "win64" else "chrome-headless-shell"
            p = os.path.join(base, platform, f"chrome-headless-shell-{platform}", exe)
            if os.path.isfile(p):
                return p
    return None


def engine_health() -> Dict[str, Any]:
    eng = engine_dir()
    node_ok = False
    playwright_ok = False
    three_ok = False
    try:
        res = subprocess.run(
            [_find_node(), "-e", "console.log(process.version)"],
            capture_output=True, text=True, timeout=8, cwd=eng if os.path.isdir(eng) else None,
        )
        node_ok = res.returncode == 0
    except Exception:
        node_ok = False
    if node_ok and os.path.isdir(eng):
        try:
            res = subprocess.run(
                [_find_node(), "-e", "import('playwright-core').then(()=>import('three')).then(()=>console.log('ok'))"],
                capture_output=True, text=True, timeout=15, cwd=eng,
                env={**os.environ, "EXPLAINER_GL": os.environ.get("EXPLAINER_GL", "")},
            )
            playwright_ok = res.returncode == 0
            three_ok = "ok" in (res.stdout or "")
        except Exception:
            pass
    chrome = os.environ.get("EXPLAINER_CHROME_PATH") or _remotion_chrome()
    has_engine = os.path.isfile(os.path.join(eng, "core", "render", "render-video.mjs"))
    catalog = load_catalog()
    styles_count = int(catalog.get("total") or len(catalog.get("styles") or []))
    ready = bool(has_engine and node_ok and playwright_ok and three_ok and styles_count > 0)
    return {
        "ready": ready,
        "node_ok": node_ok,
        "playwright_ok": playwright_ok,
        "three_ok": three_ok,
        "engine_present": has_engine,
        "styles_count": styles_count,
        "chrome_path": chrome or "",
    }


def _fallback_scenes(topic: str, duration_sec: int, language: str) -> List[Dict[str, str]]:
    clean = (topic or "Explainer video").strip()
    words = [w for w in re.split(r"\s+", clean) if w]
    core = clean[:80]
    is_en = str(language).lower().startswith("en")
    count = 4 if duration_sec >= 45 else 3
    if is_en:
        templates = [
            ("The big question", f"{core} — why it matters right now."),
            ("How it works", f"Break {core} into the one mechanism that drives it."),
            ("The key proof", f"Show the evidence behind {core} in one clear number."),
            ("What to do next", f"Give the viewer one concrete action on {core}."),
        ]
    else:
        templates = [
            ("Pertanyaan utama", f"{core} — kenapa ini penting sekarang."),
            ("Cara kerjanya", f"Bedah {core} lewat satu mekanisme inti."),
            ("Bukti kuncinya", f"Tunjukkan bukti di balik {core} dalam satu angka."),
            ("Langkah berikutnya", f"Beri satu aksi nyata tentang {core}."),
        ]
    return [
        {"heading": headings, "text": body, "voiceover": body}
        for headings, body in templates[:max(2, min(count, len(templates)))]
    ]


def _llm_scenes(topic: str, style: Dict[str, Any], aspect: str, duration_sec: int, language: str, source_url: str, reference: Optional[Dict[str, Any]] = None) -> Optional[Dict[str, Any]]:
    groq_key = os.environ.get("GROQ_API_KEY", "").strip()
    if not groq_key:
        return None
    is_en = str(language).lower().startswith("en")
    lang_name = "English" if is_en else "Bahasa Indonesia"
    scene_count = 4 if duration_sec >= 45 else 3
    ref_block = _reference_prompt_block(reference or {})
    prompt = (
        f"Create a {duration_sec}s explainer video script for topic: {topic}.\n"
        f"Visual style: {style.get('name', '')} ({style.get('description', '')}).\n"
        f"Aspect: {aspect}. Language: {lang_name}.\n"
        + (f"Reference URL (may be empty if unavailable): {source_url}\n" if source_url else "")
        + ((ref_block + "\n") if ref_block else "")
        + f"Return strict JSON: {{\"title\": string, \"scenes\": [{{\"heading\": string (max 40 chars), "
        f"\"text\": string (max 110 chars), \"voiceover\": string (spoken narration, 1-2 sentences)}}]}} "
        f"with exactly {scene_count} scenes. Use only facts present in the topic and reference content; do not invent numbers."
    )
    try:
        resp = httpx.post(
            "https://api.groq.com/openai/v1/chat/completions",
            headers={"Authorization": f"Bearer {groq_key}", "Content-Type": "application/json"},
            json={
                "model": os.environ.get("GROQ_PRIMARY_MODEL", "openai/gpt-oss-120b"),
                "temperature": 0.4,
                "max_tokens": 900,
                "messages": [
                    {"role": "system", "content": "You write concise explainer video scripts. Reply with JSON only."},
                    {"role": "user", "content": prompt},
                ],
            },
            timeout=25.0,
        )
        if resp.status_code >= 400:
            return None
        content = resp.json()["choices"][0]["message"]["content"].strip()
        start = content.find("{")
        end = content.rfind("}")
        if start < 0 or end < 0:
            return None
        data = json.loads(content[start:end + 1])
        scenes = data.get("scenes")
        if not isinstance(scenes, list) or not scenes:
            return None
        cleaned = []
        for sc in scenes[:6]:
            if not isinstance(sc, dict):
                continue
            heading = str(sc.get("heading") or scene_count)[:60]
            body = str(sc.get("text") or heading)[:160]
            vo = str(sc.get("voiceover") or body)[:320]
            cleaned.append({"heading": heading, "text": body, "voiceover": vo})
        if not cleaned:
            return None
        return {"title": str(data.get("title") or topic)[:90], "scenes": cleaned}
    except Exception:
        return None


def generate_script(
    topic: str,
    style_id: str,
    aspect: str = "9:16",
    duration_sec: int = 30,
    language: str = "id",
    source_url: str = "",
    script_scenes: Optional[List[Dict[str, Any]]] = None,
    reference: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    style = get_style(style_id) or {}
    duration_sec = max(15, min(180, int(duration_sec or 30)))
    if isinstance(script_scenes, list) and script_scenes:
        scenes = []
        for sc in script_scenes[:8]:
            if not isinstance(sc, dict):
                continue
            heading = str(sc.get("heading") or sc.get("title") or "").strip()[:80]
            body = str(sc.get("text") or sc.get("caption") or "").strip()[:220]
            vo = str(sc.get("voiceover") or sc.get("narration") or body or heading).strip()[:400]
            if heading or body or vo:
                scenes.append({"heading": heading or body[:40], "text": body or vo[:160], "voiceover": vo or body})
        title = str((script_scenes[0] or {}).get("title") if script_scenes else "") or (topic or "Explainer")[:90]
        if not scenes:
            scenes = _fallback_scenes(topic, duration_sec, language)
        return {"title": title[:90], "scenes": scenes, "estimated_duration": duration_sec, "style_id": style_id}

    if reference is None:
        reference = resolve_reference_url(source_url) if source_url else {}
    generated = _llm_scenes(topic, style, aspect, duration_sec, language, source_url, reference=reference)
    if generated:
        title = generated["title"]
        scenes = generated["scenes"]
    else:
        title = (topic or "Explainer").strip()[:90]
        scenes = _fallback_scenes(topic, duration_sec, language)
    words = sum(len(s["voiceover"].split()) for s in scenes)
    estimated = max(15, min(180, int(round(words / 2.4 + len(scenes) * 0.5)) or duration_sec))
    result = {"title": title, "scenes": scenes, "estimated_duration": estimated, "style_id": style_id}
    if reference:
        result["reference"] = {
            "url": reference.get("url"),
            "resolved": bool(reference.get("ingest")),
            "excerpt_chars": len(reference.get("excerpt") or ""),
            "name": (reference.get("ingest") or {}).get("fullName") or (reference.get("ingest") or {}).get("name") or "",
        }
    return result


def _pick_voice(language: str, voice: str) -> str:
    v = (voice or "").strip()
    if v and "-" in v:
        return v
    is_en = str(language).lower().startswith("en")
    female = v.lower() in ("female", "woman", "wanita")
    if is_en:
        return "en-US-AvaNeural" if female else "en-US-AndrewNeural"
    return "id-ID-GadisNeural" if female else "id-ID-ArdiNeural"


def build_scene_html(
    title: str,
    scenes: List[Dict[str, Any]],
    style: Dict[str, Any],
    aspect: str,
    language: str,
    duration: float,
    captions: Optional[List[Dict[str, Any]]] = None,
) -> str:
    palette = style.get("palette") or ["#FFDB26", "#FFFDF7", "#131313", "#E9DBBE"]
    accent = palette[0] if len(palette) > 0 else "#B24A2E"
    paper = palette[1] if len(palette) > 1 else "#F4EFE4"
    ink = palette[2] if len(palette) > 2 else "#17170F"
    muted = palette[3] if len(palette) > 3 else "#6C6858"
    narration = " ".join(s.get("voiceover") or s.get("text") or "" for s in scenes).strip()
    safe_title = html_lib.escape(title or "Explainer")
    scene_json = json.dumps([
        {
            "heading": s.get("heading", ""),
            "text": s.get("text", ""),
            "voiceover": s.get("voiceover", ""),
            "start": s.get("start"),
            "end": s.get("end"),
        }
        for s in scenes
    ], ensure_ascii=False)
    caption_json = json.dumps(captions or [], ensure_ascii=False)
    events = [
        {"t": round(float(s.get("start", i * (duration / max(1, len(scenes))))), 2), "sfx": "whoosh"}
        for i, s in enumerate(scenes) if i > 0
    ]
    meta = {
        "id": style.get("id") or "explainer",
        "title": title or "Explainer",
        "narration": narration,
        "lang": language,
        "bgm": style.get("bgm") or "editorial_pulse",
        "duration": round(float(duration), 2),
        "events": events,
    }
    vertical = aspect.replace("x", ":") == "9:16"
    w, h = (1080, 1920) if vertical else (1920, 1080)
    return f"""<!doctype html>
<html lang="{html_lib.escape('en' if str(language).startswith('en') else 'id')}">
<head>
<meta charset="utf-8" />
<title>{safe_title}</title>
<style>
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  html, body {{ width: {w}px; height: {h}px; overflow: hidden; background: {paper}; font-family: 'Segoe UI', Arial, sans-serif; }}
  .stage {{ position: relative; width: {w}px; height: {h}px; overflow: hidden; background: {paper}; color: {ink}; }}
  .frame {{ position: absolute; inset: 0; }}
  .accent-bar {{ position: absolute; left: 0; top: 0; height: 14px; background: {accent}; width: 100%; transform-origin: 0 50%; }}
  .meta {{ position: absolute; left: {72 if vertical else 96}px; right: {72 if vertical else 96}px; top: 64px; display:flex; justify-content:space-between; align-items:center; }}
  .brand {{ font: 600 24px/1 'Consolas', monospace; letter-spacing: .16em; text-transform: uppercase; color: {muted}; }}
  .style-tag {{ font: 600 22px/1 'Consolas', monospace; letter-spacing: .12em; text-transform: uppercase; color: {accent}; border: 2px solid {accent}; padding: 10px 16px; }}
  .beats {{ position: absolute; left: {72 if vertical else 96}px; right: {72 if vertical else 96}px; top: {220 if vertical else 180}px; bottom: {200 if vertical else 150}px; }}
  .beat {{ position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; gap: 34px; opacity: 0; }}
  .beat-heading {{ font-size: {86 if vertical else 92}px; line-height: 1.04; font-weight: 800; letter-spacing: -0.03em; color: {ink}; }}
  .beat-rule {{ width: 150px; height: 10px; background: {accent}; }}
  .beat-text {{ font-size: {46 if vertical else 44}px; line-height: 1.28; font-weight: 500; color: {muted}; max-width: {840 if vertical else 1320}px; }}
  .dots {{ position: absolute; left: {72 if vertical else 96}px; bottom: 68px; display: flex; gap: 14px; }}
  .dot {{ width: 46px; height: 6px; background: {muted}; opacity: .25; }}
  .dot.on {{ background: {accent}; opacity: 1; }}
  .captions {{ position: absolute; left: 50%; bottom: 6%; transform: translateX(-50%); max-width: 84%;
    padding: 12px 26px; border-radius: 10px; background: rgba(12,12,12,.78); color: #fff;
    font-size: 38px; line-height: 1.25; font-weight: 600; text-align: center; display: none; }}
</style>
</head>
<body>
<div class="stage" id="stage">
  <div class="frame">
    <div class="accent-bar" id="accentBar"></div>
    <div class="meta">
      <div class="brand">ShortsCraft Explainer</div>
      <div class="style-tag">{html_lib.escape(str(style.get('name') or style.get('id') or 'Explainer'))}</div>
    </div>
    <div class="beats" id="beats"></div>
    <div class="dots" id="dots"></div>
    <div class="captions" id="captions"></div>
  </div>
</div>
<script>
const DURATION = {round(float(duration), 2)};
const SCENES = {scene_json};
const CAPTIONS = {caption_json};
const META = {json.dumps(meta, ensure_ascii=False)};
window.DUR = DURATION;
window.EXPLAINER_META = META;
const beatsEl = document.getElementById('beats');
const dotsEl = document.getElementById('dots');
const captionEl = document.getElementById('captions');
function updateCaption(t) {{
  if (!captionEl) return;
  const cue = CAPTIONS.find((c) => t >= c.start && t < c.end);
  if (cue) {{
    captionEl.textContent = cue.text;
    captionEl.style.display = 'block';
  }} else {{
    captionEl.style.display = 'none';
  }}
}}
SCENES.forEach((scene, i) => {{
  const beat = document.createElement('div');
  beat.className = 'beat';
  beat.dataset.index = String(i);
  const h = document.createElement('div');
  h.className = 'beat-heading';
  h.textContent = scene.heading || '';
  const rule = document.createElement('div');
  rule.className = 'beat-rule';
  const t = document.createElement('div');
  t.className = 'beat-text';
  t.textContent = scene.text || '';
  beat.appendChild(h); beat.appendChild(rule); beat.appendChild(t);
  beatsEl.appendChild(beat);
  const dot = document.createElement('div');
  dot.className = 'dot';
  dot.dataset.index = String(i);
  dotsEl.appendChild(dot);
}});
const beatEls = [...beatsEl.querySelectorAll('.beat')];
const dotEls = [...dotsEl.querySelectorAll('.dot')];
const accentBar = document.getElementById('accentBar');
let activeIndex = -1;
function sceneAt(t) {{
  let idx = 0;
  for (let i = 0; i < SCENES.length; i++) {{
    const s = SCENES[i];
    if (typeof s.start === 'number' && typeof s.end === 'number') {{
      if (t >= s.start && t < s.end) return i;
      if (t >= s.start) idx = i;
    }} else {{
      const per = DURATION / Math.max(1, SCENES.length);
      if (t < (i + 1) * per) return i;
      idx = i;
    }}
  }}
  return idx;
}}
function seekTo(sec) {{
  const t = Math.max(0, Math.min(Number(sec) || 0, DURATION));
  const idx = sceneAt(t);
  const s = SCENES[idx] || {{}};
  const start = typeof s.start === 'number' ? s.start : idx * (DURATION / Math.max(1, SCENES.length));
  const end = typeof s.end === 'number' ? s.end : (idx + 1) * (DURATION / Math.max(1, SCENES.length));
  const per = Math.max(0.01, end - start);
  const local = Math.max(0, Math.min(1, (t - start) / per));
  updateCaption(t);
  if (idx !== activeIndex) {{
    activeIndex = idx;
    beatEls.forEach((el, i) => {{ el.style.opacity = i === idx ? '1' : '0'; }});
    dotEls.forEach((el, i) => el.classList.toggle('on', i <= idx));
  }}
  const ease = local < 0.15 ? local / 0.15 : (local > 0.85 ? (1 - local) / 0.15 : 1);
  const beat = beatEls[idx];
  if (beat) {{
    const slide = (1 - Math.min(1, ease)) * 36;
    beat.style.transform = `translateY(${{slide.toFixed(2)}}px)`;
    beat.style.opacity = String(Math.max(0, Math.min(1, ease)));
  }}
  accentBar.style.transform = `scaleX(${{(t / Math.max(DURATION, 0.01)).toFixed(4)}})`;
}}
window.seekTo = seekTo;
window.__EXPLAINER_READCHECK__ = function(t) {{
  seekTo(t);
  const rect = document.getElementById('stage').getBoundingClientRect();
  const texts = beatEls.map((beat, i) => {{
    const box = beat.getBoundingClientRect();
    return {{
      text: (SCENES[i] && (SCENES[i].heading || SCENES[i].text)) || '',
      x0: box.left, y0: box.top, x1: box.right, y1: box.bottom,
      alpha: i === activeIndex ? 1 : 0,
      role: 'text',
    }};
  }});
  return {{ width: Math.round(rect.width), height: Math.round(rect.height), texts }};
}};
seekTo(0);
window.READY = true;
</script>
</body>
</html>"""


def build_injected_scene_html(
    title: str,
    scenes: List[Dict[str, Any]],
    style: Dict[str, Any],
    aspect: str,
    language: str,
    duration: float,
    captions: Optional[List[Dict[str, Any]]] = None,
    strip_demo_labels: bool = True,
) -> str:
    """Use the style's own Three.js/Canvas demo and inject the topic payload."""
    style_id = str(style.get("id") or "")
    demo_path = os.path.join(engine_dir(), "styles", style_id, "demo", "index.html")
    if not style_id or not os.path.isfile(demo_path):
        return build_scene_html(title, scenes, style, aspect, language, duration, captions)
    try:
        with open(demo_path, "r", encoding="utf-8") as f:
            demo = f.read()
    except Exception:
        return build_scene_html(title, scenes, style, aspect, language, duration, captions)
    if "ExplainerStage" not in demo:
        return build_scene_html(title, scenes, style, aspect, language, duration, captions)

    safe_title = html_lib.escape(title or "Explainer")
    demo = re.sub(
        r"<title>.*?</title>",
        f"<title>{safe_title}</title>",
        demo,
        count=1,
        flags=re.IGNORECASE | re.DOTALL,
    )
    payload = {
        "title": title or "Explainer",
        "duration": round(float(duration), 2),
        "lang": language,
        "bgm": style.get("bgm") or "editorial_pulse",
        "captions": captions or [],
        "scenes": [
            {
                "heading": s.get("heading", ""),
                "text": s.get("text", ""),
                "voiceover": s.get("voiceover", ""),
                "start": s.get("start"),
                "end": s.get("end"),
            }
            for s in scenes
        ],
    }
    payload_json = json.dumps(payload, ensure_ascii=False).replace("</", "<\\/")
    inject = f"""
<script type="module">
(function () {{
  const PAYLOAD = {payload_json};
  const stage = window.STAGE;
  if (!stage || window.__EXPLAINER_PAYLOAD_INJECTED__) return;
  window.__EXPLAINER_PAYLOAD_INJECTED__ = true;
  const demoDur = Number(window.DUR) || Number(stage.meta && stage.meta.duration) || 12;
  const targetDur = Number(PAYLOAD.duration) || demoDur;
  const demoTitle = String((stage.meta && stage.meta.title) || "");
  const scenes = (Array.isArray(PAYLOAD.scenes) && PAYLOAD.scenes.length)
    ? PAYLOAD.scenes
    : [{{ heading: PAYLOAD.title, text: PAYLOAD.title, voiceover: PAYLOAD.title }}];
  const STRIP_DEMO_LABELS = {"true" if strip_demo_labels else "false"};
  const keepRoles = new Set(["unit", "scale", "source", "date", "formula", "geography", "location", "axis", "tick", "symbol", "coordinates"]);
  const demoDropRoles = new Set(["source", "credit", "date", "location", "geography", "coordinates"]);
  const numericRe = /^[\\s\\d.,:%+\\-\\/×x*#()]+$/;

  const hasTimedScenes = scenes.some((s) => typeof s.start === "number" && typeof s.end === "number");
  function sceneBounds(s, i) {{
    if (hasTimedScenes && typeof s.start === "number" && typeof s.end === "number") {{
      return {{ start: s.start, end: s.end }};
    }}
    const per = targetDur / Math.max(1, scenes.length);
    return {{ start: i * per, end: (i + 1) * per }};
  }}
  if (stage.meta) {{
    stage.meta.title = PAYLOAD.title;
    stage.meta.narration = scenes.map((s) => s.voiceover || s.text || "").join(" ").trim();
    stage.meta.lang = PAYLOAD.lang;
    stage.meta.bgm = PAYLOAD.bgm;
    stage.meta.chapters = scenes.map((s, i) => {{
      const b = sceneBounds(s, i);
      return {{ start: b.start, title: s.heading || "", end: b.end }};
    }});
  }}

  function sceneIndexAt(t) {{
    let idx = 0;
    for (let i = 0; i < scenes.length; i++) {{
      const b = sceneBounds(scenes[i], i);
      if (t >= b.start && t < b.end) return i;
      if (t >= b.start) idx = i;
    }}
    return idx;
  }}
  function currentScene() {{
    const demoTime = Number(stage.currentTime) || 0;
    const scaled = targetDur > 0 ? (demoTime * targetDur) / Math.max(demoDur, 0.01) : 0;
    return scenes[sceneIndexAt(scaled)] || scenes[0];
  }}

  function mapText(raw, opts) {{
    const str = String(raw == null ? "" : raw);
    if (!str.trim()) return str;
    const role = String((opts && opts.role) || "").toLowerCase();
    if (STRIP_DEMO_LABELS && demoDropRoles.has(role)) return "";
    if (numericRe.test(str)) return STRIP_DEMO_LABELS ? "" : str;
    const scene = currentScene() || scenes[0];
    if (keepRoles.has(role)) return STRIP_DEMO_LABELS ? "" : str;
    if (str === demoTitle) return PAYLOAD.title;
    let out;
    if (role.includes("title") || role.includes("headline") || role.includes("chapter") || role.includes("keyword") || role.includes("stamp") || role.includes("term") || role.includes("name") || role.includes("subject")) {{
      out = scene.heading || scene.text || PAYLOAD.title;
    }} else if (role.includes("caption") || role.includes("subtitle") || role.includes("body") || str.length > 34) {{
      out = scene.text || scene.heading || PAYLOAD.title;
    }} else {{
      out = (str.length <= 18 && scene.heading) ? scene.heading : (scene.text || scene.heading || PAYLOAD.title);
    }}
    const isLong = role.includes("caption") || role.includes("subtitle") || role.includes("body") || str.length > 34;
    const cap = isLong ? 110 : 42;
    out = String(out || "").trim();
    return out.length > cap ? out.slice(0, cap - 1).trimEnd() + "…" : out;
  }}

  let insideDrawText = false;
  const origDrawText = stage.drawText.bind(stage);
  stage.drawText = function (text, x, y, opts) {{
    const mapped = mapText(text, opts);
    insideDrawText = true;
    try {{
      return origDrawText(mapped, x, y, opts);
    }} finally {{
      insideDrawText = false;
    }}
  }};

  if (stage.ctx && typeof stage.ctx.fillText === "function") {{
    const ctx = stage.ctx;
    const origFillText = ctx.fillText.bind(ctx);
    ctx.fillText = function (text, x, y, maxWidth) {{
      if (insideDrawText) {{
        return maxWidth !== undefined ? origFillText(text, x, y, maxWidth) : origFillText(text, x, y);
      }}
      const mapped = mapText(text, {{}});
      return maxWidth !== undefined ? origFillText(mapped, x, y, maxWidth) : origFillText(mapped, x, y);
    }};
  }}

  const captions = Array.isArray(PAYLOAD.captions) ? PAYLOAD.captions : [];
  const capEl = document.createElement("div");
  capEl.id = "explainer-injected-captions";
  capEl.style.cssText = [
    "position:fixed", "left:50%", "bottom:6%", "transform:translateX(-50%)",
    "max-width:84%", "padding:12px 26px", "border-radius:10px",
    "background:rgba(12,12,12,.78)", "color:#fff", "font-weight:600",
    "font-size:" + (window.innerWidth < window.innerHeight ? "38px" : "36px"),
    "line-height:1.25", "text-align:center", "z-index:60", "display:none",
    "pointer-events:none", "font-family:'Space Grotesk','Segoe UI',Arial,sans-serif",
  ].join(";");
  document.body.appendChild(capEl);
  function updateCaption(t) {{
    if (!captions.length) return;
    const cue = captions.find((c) => t >= c.start && t < c.end);
    if (cue) {{
      capEl.textContent = cue.text;
      capEl.style.display = "block";
    }} else {{
      capEl.style.display = "none";
    }}
  }}

  const origSeek = stage.seekTo.bind(stage);
  window.seekTo = (t) => {{
    const clamped = Math.max(0, Math.min(targetDur, Number(t) || 0));
    origSeek(demoDur > 0 ? (clamped * demoDur) / targetDur : clamped);
    updateCaption(clamped);
  }};
  window.render = window.seekTo;
  const origReadcheck = window.__EXPLAINER_READCHECK__;
  if (typeof origReadcheck === "function") {{
    window.__EXPLAINER_READCHECK__ = (t) => {{
      const clamped = Math.max(0, Math.min(targetDur, Number(t) || 0));
      return origReadcheck(demoDur > 0 ? (clamped * demoDur) / targetDur : clamped);
    }};
  }}
  window.DUR = targetDur;
  window.seekTo(0);
  window.READY = true;
}})();
</script>
"""
    if "</body>" in demo:
        demo = demo.replace("</body>", inject + "\n</body>", 1)
    else:
        demo = demo + inject
    return demo


EXPLAINER_AGENT_READY_FILE = "explainer_agent_ready.json"
EXPLAINER_OVERRIDE_FILE = "explainer_agent_override.json"
EXPLAINER_LOCK_FILE = "explainer_review.lock"
EXPLAINER_LATEST_HOOK_FILE = "latest_explainer_hook.json"
EXPLAINER_WATCHER_HEARTBEAT_FILE = "explainer_watcher_heartbeat.json"
EXPLAINER_WATCHER_STALE_SECS = 25.0


def _explainer_output_root() -> str:
    return os.path.realpath(os.environ.get("OUTPUT_DIR") or OUTPUT_DIR)


def _atomic_write_json(path: str, payload: Dict[str, Any]) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    tmp = f"{path}.tmp.{os.getpid()}.{int(time.time() * 1000)}"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2, ensure_ascii=False)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def load_style_guide(style_id: str) -> str:
    """Read the official STYLE.md recipe for a style (bounded to 6000 chars)."""
    clean = str(style_id or "").strip()
    if not clean or "/" in clean or "\\" in clean or ".." in clean:
        return ""
    path = os.path.join(engine_dir(), "styles", clean, "STYLE.md")
    if not os.path.isfile(path):
        return ""
    try:
        with open(path, "r", encoding="utf-8", errors="ignore") as f:
            return f.read()[:6000].strip()
    except Exception:
        return ""


def detect_style_runtime_modules(style_id: str) -> List[str]:
    """List the runtime/three modules the style's official demo imports."""
    clean = str(style_id or "").strip()
    if not clean or "/" in clean or "\\" in clean or ".." in clean:
        return []
    demo_path = os.path.join(engine_dir(), "styles", clean, "demo", "index.html")
    if not os.path.isfile(demo_path):
        return []
    try:
        with open(demo_path, "r", encoding="utf-8", errors="ignore") as f:
            text = f.read()
    except Exception:
        return []
    modules: List[str] = []
    for match in re.finditer(r"""from\s+["']([^"']+)["']""", text):
        spec = match.group(1).strip()
        if spec == "three" or spec.startswith("/core/runtime/") or spec.startswith("./"):
            if spec not in modules:
                modules.append(spec)
    return modules


def extract_style_sfx_cues(style_id: str) -> List[str]:
    """Extract ordered unique SFX cue names declared in a style's demo/index.html."""
    clean = str(style_id or "").strip()
    if not clean or "/" in clean or "\\" in clean or ".." in clean:
        return []
    demo_path = os.path.join(engine_dir(), "styles", clean, "demo", "index.html")
    if not os.path.isfile(demo_path):
        return []
    try:
        with open(demo_path, "r", encoding="utf-8", errors="ignore") as f:
            text = f.read()
    except Exception:
        return []
    m_start = re.search(r"events\s*:\s*\[", text)
    if not m_start:
        return []
    pos = m_start.end()
    depth = 1
    while pos < len(text) and depth > 0:
        ch = text[pos]
        if ch == "[":
            depth += 1
        elif ch == "]":
            depth -= 1
        pos += 1
    block = text[m_start.end():pos - 1]
    cues: List[str] = []
    # Match both { t: 1.0, sfx: "click" } and [1.0, "paper_flip"] forms
    for m in re.finditer(r"""["']?sfx["']?\s*:\s*["']([a-z0-9_]+)["']|\[\s*[\d.]+\s*,\s*["']([a-z0-9_]+)["']\s*\]""", block):
        cue = (m.group(1) or m.group(2) or "").strip()
        if cue and cue not in cues:
            cues.append(cue)
    return cues


def build_style_sfx_events(timed_scenes: List[Dict[str, Any]], style_id: str) -> List[Dict[str, Any]]:
    """Map scene transitions to style-matched SFX cues for the 3-tier SFX engine."""
    style_cues = extract_style_sfx_cues(style_id) or ["whoosh"]
    events: List[Dict[str, Any]] = []
    for idx, sc in enumerate(timed_scenes[1:]):
        explicit = str(sc.get("sfx") or "").strip().lower()
        cue = explicit if explicit else style_cues[idx % len(style_cues)]
        events.append({"t": round(float(sc.get("start", 0.0)), 2), "sfx": cue})
    return events


BUNDLED_FONT_FACES = [
    ("Space Grotesk", 500, "SpaceGrotesk-500.woff2"),
    ("Space Grotesk", 700, "SpaceGrotesk-700.woff2"),
    ("Instrument Serif", 400, "InstrumentSerif-400.woff2"),
    ("Syne", 800, "Syne-800.woff2"),
    ("JetBrains Mono", 500, "JetBrainsMono-500.woff2"),
]


def build_explainer_font_css() -> str:
    rules = []
    for family, weight, filename in BUNDLED_FONT_FACES:
        rules.append(
            "@font-face{font-family:'%s';font-style:normal;font-weight:%d;font-display:swap;"
            "src:url('/fonts/%s') format('woff2');}" % (family, weight, filename)
        )
    return "\n".join(rules)


def inject_explainer_fonts(html: str) -> str:
    """Inject bundled editorial @font-face rules into a scene HTML head."""
    if not html or "/* explainer-bundled-fonts */" in html:
        return html
    style_block = f"<!-- explainer-bundled-fonts -->\n<style id=\"explainer-bundled-fonts\">\n/* explainer-bundled-fonts */\n{build_explainer_font_css()}\n</style>"
    if "</head>" in html:
        return html.replace("</head>", style_block + "\n</head>", 1)
    if "<head>" in html:
        return html.replace("<head>", "<head>\n" + style_block, 1)
    return style_block + "\n" + html


def emit_explainer_hook(job_id: str, out_dir: str, payload: Dict[str, Any]) -> str:
    """Write the ready hook for the agent and update the latest pointer."""
    enriched = dict(payload)
    style_id = str(enriched.get("style_id") or "").strip()
    if style_id and "style_guide" not in enriched:
        enriched["style_guide"] = load_style_guide(style_id)
    if style_id and "runtime_modules" not in enriched:
        enriched["runtime_modules"] = detect_style_runtime_modules(style_id)
    enriched.setdefault("required_runtime", {
        "script_type": "module",
        "imports": [
            "three",
            "/core/runtime/stage.js",
            "/core/runtime/physical-world.js",
            "/core/runtime/glb-loader.js",
        ],
        "features": [
            "ExplainerStage",
            "createPhysicalWorld",
            "PCFSoftShadowMap",
            "ACESFilmicToneMapping",
            "loadGLB",
        ],
    })
    enriched.setdefault("scene_quality_contract", {
        "sync": "Render ALL scenes using window.EXPLAINER_SCENES[i].start/end and set window.__EXPLAINER_USES_TIMELINE__=true; never drop the final scene.",
        "rivers": "Use a flat ribbon/water plane seated inside the valley contour (NEVER a cylindrical TubeGeometry pipe or sawtooth trench).",
        "cities": "Every city/district pin MUST show surrounding buildings, streets, trees, and windows (no bare cone/pin on empty hills).",
        "architecture": "Bridges need deck + pylons/cables + railings (never a yellow pipe); boats need pointed bow + canopy; buildings need windows + rooftops.",
        "labels": "Measure text width before drawing strip fillRect (prevent overflow), reveal strip only once glyphs fit (no '11 K' / 'SATU KO' clips), and avoid duplicate place tags.",
        "globe": "Always render continents, coastlines, and city lights (never a bare graticule sphere).",
    })
    ready_payload = {
        "job_id": job_id,
        **enriched,
        "timestamp": time.time(),
        "output_dir": os.path.abspath(out_dir),
        "override_file": os.path.abspath(os.path.join(out_dir, EXPLAINER_OVERRIDE_FILE)),
    }
    ready_path = os.path.join(out_dir, EXPLAINER_AGENT_READY_FILE)
    _atomic_write_json(ready_path, ready_payload)
    pointer = {
        "job_id": job_id,
        "topic": payload.get("topic", ""),
        "style_id": payload.get("style_id", ""),
        "aspect": payload.get("aspect", "9:16"),
        "duration_sec": payload.get("duration_sec", 30),
        "language": payload.get("language", "id"),
        "source_url": payload.get("source_url", ""),
        "reference": payload.get("reference") or {},
        "timestamp": ready_payload["timestamp"],
        "output_dir": ready_payload["output_dir"],
        "hook_file": os.path.abspath(ready_path),
        "override_file": ready_payload["override_file"],
    }
    try:
        _atomic_write_json(os.path.join(_explainer_output_root(), EXPLAINER_LATEST_HOOK_FILE), pointer)
    except Exception:
        pass
    return ready_path


def read_latest_explainer_hook() -> Optional[Dict[str, Any]]:
    root = _explainer_output_root()
    pointer_path = os.path.join(root, EXPLAINER_LATEST_HOOK_FILE)
    if not os.path.isfile(pointer_path):
        return None
    try:
        with open(pointer_path, "r", encoding="utf-8") as f:
            pointer = json.load(f)
    except Exception:
        return None
    if not isinstance(pointer, dict):
        return None
    job_id = str(pointer.get("job_id") or "").strip()
    if not job_id:
        return None
    job_dir = str(pointer.get("output_dir") or "").strip() or os.path.join(root, f"explainer_{job_id}")
    data = dict(pointer)
    ready_path = os.path.join(job_dir, EXPLAINER_AGENT_READY_FILE)
    if os.path.isfile(ready_path):
        try:
            with open(ready_path, "r", encoding="utf-8") as f:
                ready = json.load(f)
            if isinstance(ready, dict):
                data.update(ready)
        except Exception:
            pass
    data["job_id"] = job_id
    data["output_dir"] = job_dir
    data["claimed"] = is_explainer_review_active(job_dir)
    data["override_exists"] = _has_explainer_override(job_dir)
    return data


def _has_explainer_override(out_dir: str) -> bool:
    ov_path = os.path.join(out_dir, EXPLAINER_OVERRIDE_FILE)
    if not os.path.isfile(ov_path):
        return False
    try:
        with open(ov_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return bool(data and isinstance(data.get("scenes"), list) and data["scenes"])
    except Exception:
        return False


def touch_explainer_watcher_heartbeat(claimed_by: str = "antigravity") -> str:
    """Record that the Antigravity watcher is alive and polling."""
    hb_path = os.path.join(_explainer_output_root(), EXPLAINER_WATCHER_HEARTBEAT_FILE)
    _atomic_write_json(hb_path, {
        "claimed_by": str(claimed_by or "antigravity"),
        "timestamp": time.time(),
    })
    return hb_path


def is_explainer_watcher_alive(stale_secs: float = EXPLAINER_WATCHER_STALE_SECS) -> bool:
    """Return True if the watcher checked in recently (liveness, not a job timeout)."""
    hb_path = os.path.join(_explainer_output_root(), EXPLAINER_WATCHER_HEARTBEAT_FILE)
    if not os.path.isfile(hb_path):
        return False
    try:
        with open(hb_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        ts = float(data.get("timestamp") or 0.0)
        return (time.time() - ts) <= max(1.0, float(stale_secs))
    except Exception:
        return False


def claim_explainer_review(
    out_dir: str, claimed_by: str = "antigravity", ttl_seconds: float = 300.0
) -> str:
    ttl = max(30.0, min(900.0, float(ttl_seconds or 300.0)))
    lock_path = os.path.join(out_dir, EXPLAINER_LOCK_FILE)
    _atomic_write_json(lock_path, {
        "claimed_by": claimed_by,
        "timestamp": time.time(),
        "expires_at": time.time() + ttl,
        "job_id": os.path.basename(os.path.abspath(out_dir)),
    })
    return lock_path


def is_explainer_review_active(out_dir: str) -> bool:
    lock_path = os.path.join(out_dir, EXPLAINER_LOCK_FILE)
    if not os.path.isfile(lock_path):
        return False
    try:
        with open(lock_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        if time.time() < float(data.get("expires_at", 0)):
            return True
        try:
            os.remove(lock_path)
        except Exception:
            pass
        return False
    except Exception:
        return False


def release_explainer_review(out_dir: str) -> bool:
    lock_path = os.path.join(out_dir, EXPLAINER_LOCK_FILE)
    if os.path.isfile(lock_path):
        try:
            os.remove(lock_path)
            return True
        except Exception:
            return False
    return False


def _clean_override_scenes(raw_scenes: Any) -> List[Dict[str, str]]:
    cleaned: List[Dict[str, str]] = []
    if not isinstance(raw_scenes, list):
        return cleaned
    for sc in raw_scenes[:8]:
        if not isinstance(sc, dict):
            continue
        heading = str(sc.get("heading") or sc.get("title") or "").strip()[:80]
        text = str(sc.get("text") or sc.get("caption") or "").strip()[:220]
        vo = str(sc.get("voiceover") or sc.get("narration") or text or heading).strip()[:400]
        if heading or text or vo:
            item = {"heading": heading or text[:40] or vo[:40], "text": text or vo[:160], "voiceover": vo or text or heading}
            sfx = str(sc.get("sfx") or "").strip().lower()[:40]
            if sfx:
                item["sfx"] = sfx
            cleaned.append(item)
    return cleaned


def save_explainer_override(
    out_dir: str,
    title: str,
    scenes: Any,
    custom_scene_html: Optional[str] = None,
    source: str = "local_agent_antigravity",
) -> str:
    cleaned = _clean_override_scenes(scenes)
    if not cleaned:
        raise ValueError("At least one valid scene is required")
    payload: Dict[str, Any] = {
        "source": source,
        "created_at": time.time(),
        "title": str(title or "").strip()[:90],
        "scenes": cleaned,
    }
    if custom_scene_html:
        payload["custom_scene_html"] = str(custom_scene_html)
    ov_path = os.path.join(out_dir, EXPLAINER_OVERRIDE_FILE)
    _atomic_write_json(ov_path, payload)
    release_explainer_review(out_dir)
    return ov_path


async def wait_for_explainer_override(
    job_id: str, out_dir: str, wait_secs: float = 0.0
) -> Optional[Dict[str, Any]]:
    """Wait for the agent override with no timeout while watcher or claim is active."""
    def _read_override() -> Optional[Dict[str, Any]]:
        ov_path = os.path.join(out_dir, EXPLAINER_OVERRIDE_FILE)
        if not os.path.isfile(ov_path):
            return None
        try:
            with open(ov_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, dict) and _clean_override_scenes(data.get("scenes")):
                return data
        except Exception:
            return None
        return None

    existing = _read_override()
    if existing:
        return existing

    # Stay on the hook indefinitely while the watcher is polling or the job is claimed.
    # Only fall back when neither is active (or stop immediately on cancel).
    while True:
        _check_cancel(job_id)
        existing = _read_override()
        if existing:
            return existing
        if not is_explainer_review_active(out_dir) and not is_explainer_watcher_alive():
            return None
        await asyncio.sleep(0.5)


def inject_custom_scene_captions(
    html: str,
    duration: float,
    captions: Optional[List[Dict[str, Any]]] = None,
    scenes: Optional[List[Dict[str, Any]]] = None,
) -> str:
    """Keep an agent-authored scene HTML deterministic, timeline-synced, and captioned."""
    captions_json = json.dumps(captions or [], ensure_ascii=False).replace("</", "<\\/")
    scenes_json = json.dumps([
        {
            "heading": s.get("heading", ""),
            "text": s.get("text", ""),
            "voiceover": s.get("voiceover", ""),
            "start": s.get("start"),
            "end": s.get("end"),
        }
        for s in (scenes or [])
    ], ensure_ascii=False).replace("</", "<\\/")
    inject = f"""
<script type="module">
(function () {{
  const DUR = {round(float(duration), 2)};
  const CAPTIONS = {captions_json};
  const SCENES = {scenes_json};
  window.EXPLAINER_DURATION = DUR;
  window.EXPLAINER_SCENES = SCENES;
  const nativeDur = Number(window.DUR) || DUR;
  window.DUR = DUR;
  const capEl = document.createElement("div");
  capEl.id = "explainer-custom-captions";
  capEl.style.cssText = [
    "position:fixed", "left:50%", "bottom:6%", "transform:translateX(-50%)",
    "max-width:84%", "padding:12px 26px", "border-radius:10px",
    "background:rgba(12,12,12,.78)", "color:#fff", "font-weight:600",
    "font-size:36px", "line-height:1.25", "text-align:center", "z-index:60",
    "display:none", "pointer-events:none", "font-family:'Space Grotesk','Segoe UI',Arial,sans-serif",
  ].join(";");
  document.body.appendChild(capEl);
  function updateCaption(t) {{
    if (!CAPTIONS.length) return;
    const cue = CAPTIONS.find((c) => t >= c.start && t < c.end);
    if (cue) {{
      capEl.textContent = cue.text;
      capEl.style.display = "block";
    }} else {{
      capEl.style.display = "none";
    }}
  }}
  function wrapSeek() {{
    if (typeof window.seekTo !== "function" || window.seekTo.__captioned) return Boolean(window.OPENER || window.STAGE || window.READY !== undefined);
    const orig = window.seekTo;
    window.seekTo = function (t) {{
      const clamped = Math.max(0, Math.min(DUR, Number(t) || 0));
      const mapped = (nativeDur > 0 && Math.abs(nativeDur - DUR) > 0.5 && !window.__EXPLAINER_USES_TIMELINE__)
        ? (clamped * nativeDur) / Math.max(DUR, 0.01)
        : clamped;
      const res = orig(mapped);
      updateCaption(clamped);
      return res;
    }};
    window.seekTo.__captioned = true;
    return true;
  }}
  if (!wrapSeek()) {{
    let tries = 0;
    const timer = setInterval(() => {{
      tries += 1;
      if (wrapSeek() || tries > 150) clearInterval(timer);
    }}, 30);
  }}
  updateCaption(0);
}})();
</script>
"""
    if "</body>" in html:
        return html.replace("</body>", inject + "\n</body>", 1)
    return html + inject


def merge_audio_tracks(base_wav: str, extra_wav: str, out_wav: str) -> bool:
    """Mix an SFX track into an existing mastered WAV without clipping."""
    if not base_wav or not extra_wav or not os.path.isfile(base_wav) or not os.path.isfile(extra_wav):
        return False
    tmp_out = out_wav + ".tmp.wav"
    try:
        proc = subprocess.run(
            [
                "ffmpeg", "-y", "-i", base_wav, "-i", extra_wav,
                "-filter_complex", "[0:a][1:a]amix=inputs=2:duration=first:normalize=0[a]",
                "-map", "[a]", "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", tmp_out,
            ],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120,
        )
        if proc.returncode != 0 or not os.path.isfile(tmp_out) or os.path.getsize(tmp_out) < 44:
            return False
        os.replace(tmp_out, out_wav)
        return True
    except Exception:
        try:
            if os.path.exists(tmp_out):
                os.remove(tmp_out)
        except Exception:
            pass
        return False


def _run_cmd(job_id: str, cmd: List[str], cwd: str, env: Dict[str, str], timeout: int = 3600) -> Tuple[int, str]:
    proc = subprocess.Popen(
        cmd,
        cwd=cwd,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    ACTIVE_PROCS[job_id] = proc
    try:
        out, _ = proc.communicate(timeout=timeout)
        return proc.returncode, out or ""
    except subprocess.TimeoutExpired:
        proc.kill()
        return 124, f"Command timed out after {timeout}s"
    finally:
        ACTIVE_PROCS.pop(job_id, None)


async def _run_cmd_async(job_id: str, cmd: List[str], cwd: str, env: Dict[str, str], timeout: int = 3600) -> Tuple[int, str]:
    return await asyncio.to_thread(_run_cmd, job_id, cmd, cwd, env, timeout)


def request_cancel(job_id: str) -> bool:
    ev = CANCEL_EVENTS.get(job_id)
    if ev:
        ev.set()
    proc = ACTIVE_PROCS.get(job_id)
    if proc and proc.poll() is None:
        try:
            proc.terminate()
        except Exception:
            pass
    return bool(ev or proc)


def _check_cancel(job_id: str) -> None:
    ev = CANCEL_EVENTS.get(job_id)
    if ev and ev.is_set():
        raise asyncio.CancelledError()


async def run_explainer_job(job_id: str, params: Dict[str, Any], state: Dict[str, Any]) -> None:
    cancel_event = asyncio.Event()
    CANCEL_EVENTS[job_id] = cancel_event
    style = get_style(str(params.get("style_id") or "")) or {}
    aspect = params.get("aspect") if params.get("aspect") in ("9:16", "16:9") else "9:16"
    language = params.get("language") if params.get("language") in ("id", "en") else "id"
    duration = max(15, min(180, int(params.get("duration_sec") or 30)))
    engine = engine_dir()
    out_dir = os.path.join(OUTPUT_DIR, f"explainer_{job_id}")
    os.makedirs(out_dir, exist_ok=True)
    env = {**os.environ, "EXPLAINER_PYTHON": sys.executable}
    chrome = os.environ.get("EXPLAINER_CHROME_PATH") or _remotion_chrome()
    if chrome:
        env["EXPLAINER_CHROME_PATH"] = chrome

    def log(line: str) -> None:
        if not line:
            return
        state.setdefault("logs", []).append(str(line)[-2000:])
        if len(state["logs"]) > 300:
            state["logs"] = state["logs"][-300:]

    def set_phase(phase: str, progress: int) -> None:
        state["phase"] = phase
        state["phase_label"] = dict(PHASES).get(phase, phase)
        state["progress"] = progress

    try:
        state["status"] = "running"
        set_phase("script", 8)
        topic = str(params.get("topic") or "")
        style_id = str(params.get("style_id") or "")
        source_url = str(params.get("source_url") or "")
        user_scenes = params.get("script_scenes")
        custom_scene_html = None
        override = None
        reference: Dict[str, Any] = {}
        if not user_scenes and source_url:
            reference = await asyncio.to_thread(resolve_reference_url, source_url)
            log(f"[script] reference url resolved via repo-ingest: {source_url}")

        if not user_scenes:
            emit_explainer_hook(job_id, out_dir, {
                "topic": topic,
                "style_id": style_id,
                "style_meta": style,
                "aspect": aspect,
                "duration_sec": duration,
                "language": language,
                "source_url": source_url,
                "reference": reference,
            })
            state["hook_emitted"] = True
            if is_explainer_watcher_alive() or is_explainer_review_active(out_dir):
                log("[EXPLAINER HOOK] Watcher active — waiting for Antigravity agent until submitted (no timeout).")
                override = await wait_for_explainer_override(job_id, out_dir)
            else:
                override = None

        if override:
            title = str(override.get("title") or topic or "Explainer").strip()[:90]
            scenes = _clean_override_scenes(override.get("scenes"))
            custom_scene_html = override.get("custom_scene_html")
            log(f"🎯 [EXPLAINER HOOK] Using Antigravity agent override ({len(scenes)} scenes)")
        else:
            if not user_scenes:
                log("[EXPLAINER HOOK] No active agent watcher; falling back to Groq scriptwriter.")
            script = generate_script(
                topic=topic,
                style_id=style_id,
                aspect=aspect,
                duration_sec=duration,
                language=language,
                source_url=source_url,
                script_scenes=user_scenes,
                reference=reference or None,
            )
            title = script["title"]
            scenes = script["scenes"]

        narration = " ".join(s.get("voiceover") or s.get("text") or "" for s in scenes).strip()
        words = max(1, len(narration.split()))
        duration = max(15, min(180, float(params.get("duration_sec") or duration)))
        state["title"] = title or topic or "Explainer"
        state["scenes"] = scenes
        log(f"[script] {len(scenes)} scene(s), ~{words} words, target {duration:.0f}s")
        _check_cancel(job_id)

        set_phase("audio", 25)
        voice_wav = os.path.join(out_dir, "voice.wav")
        captions_json = os.path.join(out_dir, "captions.json")
        captions_srt = os.path.join(out_dir, "captions.srt")
        tts_lang = "id" if language == "id" else "en"
        voice = _pick_voice(language, str(params.get("voice") or ""))
        rc, out = await _run_cmd_async(
            job_id,
            [
                sys.executable, os.path.join(engine, "core", "audio", "tts_align.py"),
                "--text", narration,
                "--lang", tts_lang,
                "--voice", voice,
                "--out-wav", voice_wav,
                "--out-json", captions_json,
                "--out-srt", captions_srt,
            ],
            engine, env, timeout=600,
        )
        log(f"[audio] tts exit={rc} {out.strip()[:400]}")
        if rc != 0 or not os.path.isfile(voice_wav):
            raise RuntimeError(f"TTS failed: {out.strip()[:300]}")
        _check_cancel(job_id)

        captions_data, audio_duration = load_audio_timing(captions_json, voice_wav)
        if audio_duration <= 0:
            audio_duration = float(duration)
        timed_scenes, duration, caption_list = build_scene_timeline(
            scenes, captions_data, audio_duration, voice_offset=VOICE_OFFSET
        )
        state["scenes"] = timed_scenes
        state["duration_sec"] = round(duration, 2)
        log(f"[audio] voice {audio_duration:.2f}s -> video {duration:.2f}s ({len(caption_list)} caption cues)")
        _check_cancel(job_id)

        if custom_scene_html:
            scene_html = inject_custom_scene_captions(
                custom_scene_html, duration, caption_list, scenes=timed_scenes
            )
            log("[script] using agent custom_scene_html (timeline-synced)")
        else:
            scene_html = build_injected_scene_html(
                state["title"], timed_scenes, style, aspect, language, duration, captions=caption_list
            )
        scene_html = inject_explainer_fonts(scene_html)
        scene_path = os.path.join(out_dir, "scene.html")
        with open(scene_path, "w", encoding="utf-8") as f:
            f.write(scene_html)
        set_phase("qa", 42)
        node = _find_node()
        rc, out = await _run_cmd_async(
            job_id,
            [node, os.path.join(engine, "core", "render", "readcheck.mjs"), scene_path, "--aspect", aspect],
            engine, env, timeout=240,
        )
        log(f"[qa] readcheck exit={rc} {out.strip()[:400]}")
        if rc != 0:
            log("[qa] readcheck reported issues; continuing to render")
        _check_cancel(job_id)

        set_phase("audio", 54)
        mix_wav = os.path.join(out_dir, "mix.wav")
        sfx_wav = os.path.join(out_dir, "sfx_track.wav")
        smart_sfx_ok = False
        events = build_style_sfx_events(timed_scenes, style_id)
        events_path = os.path.join(out_dir, "events.json")
        try:
            from services import sfx_engine
            smart_enabled = sfx_engine.smart_sfx_enabled()
        except Exception:
            sfx_engine = None
            smart_enabled = False
        if smart_enabled and sfx_engine is not None:
            try:
                sfx_res = await asyncio.to_thread(
                    sfx_engine.build_sfx_track, events, duration, sfx_wav
                )
                smart_sfx_ok = bool(sfx_res.get("ok") and sfx_res.get("path"))
                log(
                    f"[sfx] smart 3-tier track: placed {sfx_res.get('events_placed')}/"
                    f"{sfx_res.get('events_requested')} tiers={sfx_res.get('tiers_used')}"
                )
            except Exception as exc:
                smart_sfx_ok = False
                log(f"[sfx] smart sfx skipped: {exc}")
            # Anti-doubling: suppress mix_master's synthetic whoosh only when the
            # smart 3-tier track actually resolved; otherwise keep the fallback.
            with open(events_path, "w", encoding="utf-8") as f:
                json.dump([] if smart_sfx_ok else events, f)
        else:
            with open(events_path, "w", encoding="utf-8") as f:
                json.dump(events, f)
        bgm = (style.get("bgm") or "editorial_pulse") if params.get("bgm_enabled", True) else "none"
        mix_args = [
            sys.executable, os.path.join(engine, "core", "audio", "mix_master.py"),
            "--duration", str(duration),
            "--bgm", bgm,
            "--events-json", events_path,
            "--out", mix_wav,
            "--voice", voice_wav,
        ]
        rc, out = await _run_cmd_async(job_id, mix_args, engine, env, timeout=600)
        log(f"[audio] mix exit={rc} {out.strip()[:400]}")
        if rc != 0 or not os.path.isfile(mix_wav):
            log("[audio] mix failed; rendering silent video")
            mix_wav = None
        elif smart_sfx_ok:
            merged = await asyncio.to_thread(merge_audio_tracks, mix_wav, sfx_wav, mix_wav)
            if merged:
                log(f"[sfx] merged {os.path.basename(sfx_wav)} into {os.path.basename(mix_wav)}")
            else:
                log("[sfx] failed to merge sfx track; keeping base mix")
        _check_cancel(job_id)

        set_phase("render", 55)
        final_mp4 = os.path.join(out_dir, "final.mp4")
        try:
            render_scale = max(1.0, min(2.0, float(os.environ.get("EXPLAINER_RENDER_SCALE", "1.0") or 1.0)))
        except (TypeError, ValueError):
            render_scale = 1.0
        try:
            render_crf = max(14, min(28, int(os.environ.get("EXPLAINER_CRF", "18") or 18)))
        except (TypeError, ValueError):
            render_crf = 18
        render_preset = str(os.environ.get("EXPLAINER_PRESET", "veryfast") or "veryfast").strip()
        render_args = [
            node, os.path.join(engine, "core", "render", "render-video.mjs"),
            scene_path,
            "--aspect", aspect,
            "--fps", "30",
            "--scale", str(render_scale),
            "--crf", str(render_crf),
            "--preset", render_preset,
            "--duration", str(duration),
            "--out", final_mp4,
        ]
        if mix_wav:
            render_args.extend(["--audio", mix_wav])
        rc, out = await _run_cmd_async(job_id, render_args, engine, env, timeout=3600)
        log(f"[render] exit={rc} {out.strip()[:500]}")
        if rc != 0 or not os.path.isfile(final_mp4) or os.path.getsize(final_mp4) < 1024:
            raise RuntimeError(f"Render failed: {out.strip()[:400]}")
        _check_cancel(job_id)

        set_phase("mux", 96)
        state["video_url"] = f"/videos/explainer_{job_id}/final.mp4"
        state["progress"] = 100
        state["phase"] = "mux"
        state["phase_label"] = "5. Final MP4"
        state["status"] = "completed"
        log(f"[done] {state['video_url']}")
    except asyncio.CancelledError:
        state["status"] = "cancelled"
        state["error"] = "Cancelled by user"
        log("[cancel] render cancelled")
    except Exception as exc:
        state["status"] = "error"
        state["error"] = str(exc)[:600]
        log(f"[error] {state['error']}")
    finally:
        CANCEL_EVENTS.pop(job_id, None)
        ACTIVE_PROCS.pop(job_id, None)
