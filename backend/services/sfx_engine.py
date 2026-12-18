"""Smart SFX 3-tier engine: local real foley -> Openverse CC0 -> earshot synth.

Every function is fail-open: a missing library, offline network, or missing
synth tool never raises into the render pipeline.
"""

import hashlib
import json
import math
import os
import random
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import time
import wave
from typing import Any, Dict, List, Optional

import httpx

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
OUTPUT_DEFAULT = os.path.join(REPO_ROOT, "output")

INTENTS: Dict[str, Dict[str, Any]] = {
    "whoosh": {
        "keywords": ["whoosh", "swoosh", "transition", "swish", "air"],
        "openverse_query": "soft whoosh transition",
        "earshot_prompt": "soft clean whoosh transition",
    },
    "paper_fold": {
        "keywords": ["paper", "fold", "origami", "page", "rustle"],
        "openverse_query": "paper fold",
        "earshot_prompt": "crisp paper fold",
    },
    "clay_pop": {
        "keywords": ["pop", "bubble", "clay", "squish", "bloop"],
        "openverse_query": "bubble pop",
        "earshot_prompt": "soft playful pop",
    },
    "ink_scratch": {
        "keywords": ["pen", "ink", "scratch", "write", "writing", "brush"],
        "openverse_query": "pen writing",
        "earshot_prompt": "pen stroke on paper",
    },
    "coin_drop": {
        "keywords": ["coin", "clink", "metal", "cash", "money", "drop"],
        "openverse_query": "coin clink metal",
        "earshot_prompt": "single coin drop",
    },
    "stamp_hit": {
        "keywords": ["stamp", "thud", "stomp", "impact", "bang"],
        "openverse_query": "rubber stamp thud",
        "earshot_prompt": "crisp stamp thud",
    },
    "gavel_hit": {
        "keywords": ["gavel", "wood", "knock", "hammer", "court"],
        "openverse_query": "wooden gavel hit",
        "earshot_prompt": "wooden gavel knock",
    },
    "shield_block": {
        "keywords": ["shield", "block", "metallic", "thud", "guard"],
        "openverse_query": "soft metallic thud",
        "earshot_prompt": "clean impact block",
    },
    "gear_spin": {
        "keywords": ["gear", "mechanical", "click", "ratchet", "spin", "flywheel"],
        "openverse_query": "mechanical click gear",
        "earshot_prompt": "soft mechanical click",
    },
    "ui_click": {
        "keywords": ["click", "ui", "tick", "interface", "tap"],
        "openverse_query": "clean interface click",
        "earshot_prompt": "subtle ui click",
    },
}

STYLE_DEFAULT_SFX = {
    "clay_motion": "clay_pop",
    "ink_motion": "ink_scratch",
    "origami": "paper_fold",
    "three_3d": "whoosh",
}

AUDIO_EXTS = (".wav", ".mp3", ".ogg", ".m4a", ".flac", ".aac")
_PITCH_VARIANTS = (1.0, 1.035, 0.968, 1.02, 0.982)
_VOLUMEDETECT_MEAN_RE = re.compile(r"mean_volume:\s*(-?\d+(?:\.\d+)?)\s*dB", re.IGNORECASE)


def smart_sfx_enabled() -> bool:
    return os.environ.get("ENABLE_SMART_SFX", "1").strip().lower() not in ("0", "false", "no", "off")


def _pitch_jitter_enabled() -> bool:
    return os.environ.get("SFX_PITCH_JITTER", "1").strip().lower() not in ("0", "false", "no", "off")


def _output_root() -> str:
    return os.path.realpath(os.environ.get("OUTPUT_DIR") or OUTPUT_DEFAULT)


def cache_dir() -> str:
    raw = os.environ.get("SFX_CACHE_DIR", "").strip()
    path = raw or os.path.join(_output_root(), ".sfx_cache")
    os.makedirs(path, exist_ok=True)
    return path


def library_dir() -> str:
    raw = os.environ.get("SFX_LIBRARY_DIR", "").strip()
    if raw:
        return raw
    bundled = os.path.join(REPO_ROOT, "backend", "assets", "sfx")
    return bundled if os.path.isdir(bundled) else ""


def _intent_info(intent: str) -> Dict[str, Any]:
    key = re.sub(r"[^a-z0-9_]+", "_", str(intent or "whoosh").strip().lower()).strip("_") or "whoosh"
    if key in INTENTS:
        return INTENTS[key]
    words = key.replace("_", " ")
    return {
        "keywords": [w for w in words.split() if w],
        "openverse_query": words,
        "earshot_prompt": words,
    }


def _cache_key(intent: str) -> str:
    return hashlib.sha256(str(intent).encode("utf-8")).hexdigest()


def _probe_duration(path: str) -> float:
    if not path or not os.path.isfile(path):
        return 0.0
    if path.lower().endswith(".wav"):
        try:
            with wave.open(path, "rb") as wf:
                rate = wf.getframerate()
                if rate > 0:
                    return wf.getnframes() / float(rate)
        except Exception:
            pass
    try:
        out = subprocess.check_output(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration",
             "-of", "default=noprint_wrappers=1:nokey=1", path],
            text=True, timeout=10,
        ).strip()
        return float(out)
    except Exception:
        return 0.0


def _normalize_to_wav(src: str, dest: str, max_duration: float = 4.0) -> str:
    os.makedirs(os.path.dirname(os.path.abspath(dest)), exist_ok=True)
    dur = _probe_duration(src)
    if dur <= 0:
        dur = max_duration
    dur = max(0.05, min(float(dur), float(max_duration or 4.0)))
    fade_out = max(0.0, dur - 0.005)
    af = (
        "silenceremove=start_periods=1:start_threshold=-45dB:"
        "stop_periods=1:stop_threshold=-45dB,"
        f"atrim=0:{dur:.3f},"
        f"afade=t=in:st=0:d=0.005,afade=t=out:st={fade_out:.3f}:d=0.005"
    )
    subprocess.run(
        ["ffmpeg", "-y", "-i", src, "-af", af, "-ar", "48000", "-ac", "2",
         "-c:a", "pcm_s16le", dest],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True, timeout=60,
    )
    return dest


def _read_cache_meta(meta_path: str, fallback: Dict[str, Any]) -> Dict[str, Any]:
    try:
        if os.path.isfile(meta_path):
            with open(meta_path, "r", encoding="utf-8") as f:
                meta = json.load(f)
            if isinstance(meta, dict):
                merged = dict(fallback)
                merged.update(meta)
                return merged
    except Exception:
        pass
    return fallback


def _tier1_local_foley(intent: str, max_duration: float, variant_idx: int = 0) -> Optional[Dict[str, Any]]:
    lib = library_dir()
    if not lib or not os.path.isdir(lib):
        return None
    info = _intent_info(intent)
    keywords = [str(k).lower() for k in info.get("keywords", [])]
    intent_words = [w for w in str(intent).lower().replace("_", " ").split() if w]
    scored: List[tuple] = []
    for root, _dirs, files in os.walk(lib):
        for name in files:
            if not name.lower().endswith(AUDIO_EXTS):
                continue
            stem = os.path.splitext(name)[0].lower()
            score = 0
            if intent and intent in stem:
                score += 10
            for kw in keywords + intent_words:
                if kw and kw in stem:
                    score += 4 if kw in keywords else 2
            if score <= 0:
                continue
            path = os.path.join(root, name)
            dur = _probe_duration(path)
            if dur > 0 and dur > max(max_duration, 4.0):
                continue
            scored.append((-score, stem, path))
    if not scored:
        return None
    scored.sort()
    top_score = scored[0][0]
    top_matches = [item for item in scored if item[0] == top_score]
    chosen = top_matches[max(0, int(variant_idx)) % len(top_matches)]
    path = chosen[2]
    return {
        "path": path,
        "tier": "local_real",
        "intent": intent,
        "duration_sec": round(_probe_duration(path), 3),
        "attribution": {"source": "local_library", "file": os.path.basename(path)},
    }


def _tier2_openverse(intent: str, max_duration: float, tmp_dir: str) -> Optional[Dict[str, Any]]:
    raw_flag = os.environ.get("OPENVERSE_SFX_ENABLED", "1").strip().lower()
    if raw_flag in ("0", "false", "off", "no"):
        return None
    info = _intent_info(intent)
    query = info.get("openverse_query") or str(intent).replace("_", " ")
    try:
        resp = httpx.get(
            "https://api.openverse.org/v1/audio/",
            params={"q": query, "license": "cc0", "page_size": 8},
            headers={"User-Agent": "ShortsCraft-SFX/1.0"},
            timeout=10.0,
            follow_redirects=True,
        )
        if getattr(resp, "status_code", 0) != 200:
            return None
        results = (resp.json() or {}).get("results") or []
        for item in results:
            if not isinstance(item, dict):
                continue
            try:
                dur_raw = float(item.get("duration") or 0)
            except (TypeError, ValueError):
                dur_raw = 0.0
            # Openverse reports audio duration in milliseconds.
            dur = dur_raw / 1000.0 if dur_raw > 60.0 else dur_raw
            if dur > 6.0:
                continue
            url = item.get("url") or item.get("download") or item.get("audio")
            if not url:
                continue
            dl = httpx.get(url, headers={"User-Agent": "ShortsCraft-SFX/1.0"}, timeout=20.0, follow_redirects=True)
            if getattr(dl, "status_code", 0) != 200 or not getattr(dl, "content", b""):
                continue
            ext = os.path.splitext(str(url).split("?")[0])[1].lower() or ".mp3"
            src_tmp = os.path.join(tmp_dir, f"openverse_{_cache_key(intent)[:10]}{ext}")
            with open(src_tmp, "wb") as f:
                f.write(dl.content)
            attribution = {
                "source": "openverse_cc0",
                "title": str(item.get("title") or "")[:120],
                "creator": str(item.get("creator") or "")[:120],
                "license": str(item.get("license") or "cc0"),
                "landing_url": str(item.get("foreign_landing_url") or item.get("detail_url") or "")[:300],
            }
            return {
                "path": src_tmp,
                "tier": "openverse_cc0",
                "intent": intent,
                "duration_sec": round(dur or _probe_duration(src_tmp), 3),
                "attribution": attribution,
            }
    except Exception:
        return None
    return None


def _resolve_earshot_bin() -> Optional[str]:
    """Find earshot in the active venv before falling back to PATH."""
    env_bin = os.environ.get("EARSHOT_BIN", "").strip()
    if env_bin and os.path.isfile(env_bin):
        return env_bin

    py_dir = os.path.dirname(os.path.abspath(sys.executable))
    for name in ("earshot", "earshot.exe"):
        candidate = os.path.join(py_dir, name)
        if os.path.isfile(candidate):
            return candidate

    return shutil.which("earshot")


def _tier3_earshot(intent: str, tmp_dir: str) -> Optional[Dict[str, Any]]:
    info = _intent_info(intent)
    prompt = info.get("earshot_prompt") or str(intent).replace("_", " ")
    bin_path = _resolve_earshot_bin()
    if not bin_path:
        return None
    out_tmp = os.path.join(tmp_dir, f"earshot_{_cache_key(intent)[:10]}.wav")
    try:
        proc = subprocess.run(
            [bin_path, "make", prompt, "-o", out_tmp],
            capture_output=True, text=True, timeout=120,
        )
        if proc.returncode != 0 or not os.path.isfile(out_tmp) or os.path.getsize(out_tmp) <= 0:
            return None
        return {
            "path": out_tmp,
            "tier": "earshot",
            "intent": intent,
            "duration_sec": round(_probe_duration(out_tmp), 3),
            "attribution": {"source": "earshot", "prompt": prompt},
        }
    except Exception:
        return None


def _tier4_builtin_synth(intent: str, tmp_dir: str) -> Optional[Dict[str, Any]]:
    """Deterministic stdlib WAV fallback so a known intent never goes silent."""
    clean = str(intent or "whoosh").strip().lower() or "whoosh"
    durations = {
        "clay_pop": 0.15,
        "ink_scratch": 0.28,
        "paper_fold": 0.24,
        "whoosh": 0.32,
    }
    duration = durations.get(clean, 0.32)
    sr = 48000
    total = max(1, int(duration * sr))
    rng = random.Random(f"shortscraft-sfx-{clean}")
    left: List[float] = []
    right: List[float] = []
    prev_noise = 0.0

    for index in range(total):
        t = index / sr
        progress = index / max(1, total - 1)
        if clean == "clay_pop":
            freq = 220.0 + (680.0 - 220.0) * (progress ** 0.55)
            phase = 2.0 * math.pi * freq * t
            env = min(1.0, t / 0.006) * math.exp(-t * 26.0)
            sample = (math.sin(phase) * 0.8 + math.sin(phase * 2.0) * 0.2) * env
        elif clean == "ink_scratch":
            noise = rng.uniform(-1.0, 1.0)
            high = noise - prev_noise
            prev_noise = noise
            stroke = 0.5 + 0.5 * math.sin(2.0 * math.pi * 7.0 * t)
            stroke_env = math.sin(math.pi * min(1.0, max(0.0, (t / duration)))) ** 0.6
            two_strokes = abs(math.sin(2.0 * math.pi * 3.2 * t))
            sample = (high * 0.45 + noise * 0.10) * stroke * stroke_env * (0.55 + 0.45 * two_strokes)
        elif clean == "paper_fold":
            noise = rng.uniform(-1.0, 1.0)
            high = noise - prev_noise
            prev_noise = noise
            attack = min(1.0, t / 0.004)
            crackle = math.exp(-t * 45.0) * (0.7 + 0.3 * rng.uniform(-1.0, 1.0))
            rustle = math.exp(-t * 9.0) * (0.22 + 0.1 * math.sin(2.0 * math.pi * 31.0 * t))
            sample = attack * (high * 0.55 * crackle + noise * rustle)
        else:
            # whoosh / default: smooth air sweep with a bell envelope.
            noise = rng.uniform(-1.0, 1.0)
            smooth = prev_noise * 0.88 + noise * 0.12
            prev_noise = smooth
            env = math.sin(math.pi * progress) ** 1.6
            sample = smooth * env * (0.55 + 0.45 * math.sin(2.0 * math.pi * (0.6 + 1.4 * progress) * t))
        sample = max(-1.0, min(1.0, sample * 0.9))
        pan = 0.02 * math.sin(2.0 * math.pi * 0.7 * t)
        left.append(sample * (1.0 - pan))
        right.append(sample * (1.0 + pan))

    out_path = os.path.join(tmp_dir, f"builtin_{_cache_key(clean)[:10]}.wav")
    try:
        os.makedirs(tmp_dir, exist_ok=True)
        with wave.open(out_path, "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(sr)
            frames = bytearray()
            for i in range(total):
                frames += struct.pack("<hh", int(left[i] * 32767), int(right[i] * 32767))
            wf.writeframes(bytes(frames))
    except Exception:
        return None
    return {
        "path": out_path,
        "tier": "builtin_synth",
        "intent": clean,
        "duration_sec": round(duration, 3),
        "attribution": {"source": "builtin_synth"},
    }


def resolve_sfx(intent: str, *, max_duration: float = 2.5, variant_idx: int = 0) -> Optional[Dict[str, Any]]:
    """Resolve an intent through cache -> local foley -> Openverse -> earshot."""
    try:
        clean = str(intent or "whoosh").strip().lower() or "whoosh"
        cdir = cache_dir()
        variant_num = max(0, int(variant_idx or 0))
        local_variant = _tier1_local_foley(clean, max_duration, variant_idx=variant_num) if variant_num > 0 else None
        if local_variant and local_variant.get("path"):
            key = _cache_key(f"{clean}:local:{os.path.basename(local_variant['path'])}")
        else:
            key = _cache_key(clean)
        cache_wav = os.path.join(cdir, f"{key}.wav")
        meta_path = os.path.join(cdir, f"{key}.json")
        if os.path.isfile(cache_wav) and os.path.getsize(cache_wav) > 44:
            fallback = {
                "path": cache_wav,
                "tier": "cache",
                "intent": clean,
                "duration_sec": round(_probe_duration(cache_wav), 3),
            }
            return _read_cache_meta(meta_path, fallback)

        tmp_dir = tempfile.mkdtemp(prefix="sfx-resolve-")
        try:
            found = local_variant or _tier1_local_foley(clean, max_duration, variant_idx=variant_num)
            if not found:
                found = _tier2_openverse(clean, max_duration, tmp_dir)
            if not found:
                found = _tier3_earshot(clean, tmp_dir)
            if not found:
                found = _tier4_builtin_synth(clean, tmp_dir)
            if not found or not found.get("path") or not os.path.isfile(found["path"]):
                return None
            if found.get("tier") == "builtin_synth":
                # Tier 4 is already 48kHz stereo PCM with a clean envelope.
                shutil.copyfile(found["path"], cache_wav)
            else:
                _normalize_to_wav(
                    found["path"], cache_wav, max_duration=max(0.1, float(max_duration or 2.5))
                )
            result = {
                "path": cache_wav,
                "tier": found.get("tier", "unknown"),
                "intent": clean,
                "duration_sec": round(_probe_duration(cache_wav), 3),
            }
            if found.get("attribution"):
                result["attribution"] = found["attribution"]
            try:
                with open(meta_path, "w", encoding="utf-8") as f:
                    json.dump(result, f, indent=2, ensure_ascii=False)
            except Exception:
                pass
            return result
        finally:
            shutil.rmtree(tmp_dir, ignore_errors=True)
    except Exception:
        return None


def _measure_speech_mean_db(video_path: Optional[str]) -> Optional[float]:
    """Measure clip audio mean_volume in dB via FFmpeg volumedetect (fail-open)."""
    if not video_path or not os.path.isfile(video_path):
        return None
    try:
        proc = subprocess.run(
            ["ffmpeg", "-hide_banner", "-nostdin", "-i", video_path, "-af", "volumedetect", "-f", "null", os.devnull],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            text=True,
            timeout=5,
            check=False,
        )
        stderr = getattr(proc, "stderr", "") or ""
        match = _VOLUMEDETECT_MEAN_RE.search(stderr)
        if not match:
            return None
        val = float(match.group(1))
        return round(val, 2) if math.isfinite(val) else None
    except Exception:
        return None


def resolve_adaptive_gain_db(speech_mean_db: Optional[float] = None) -> float:
    """Resolve SFX gain: manual SFX_GAIN_DB overrides speech-adaptive gain.

    Defaults keep illustration SFX clearly audible above speech (+10 dB offset
    over mean speech, capped at -1.5 dB with an output limiter preventing clipping).
    """
    raw_manual = os.environ.get("SFX_GAIN_DB", "").strip()
    if raw_manual:
        try:
            return float(raw_manual)
        except ValueError:
            pass
    if speech_mean_db is not None and math.isfinite(speech_mean_db):
        try:
            offset = float(os.environ.get("SFX_SPEECH_OFFSET_DB", "10.0") or "10.0")
        except ValueError:
            offset = 10.0
        return round(max(-12.0, min(-1.5, float(speech_mean_db) + offset)), 2)
    return -4.0


def build_sfx_events_from_cues(cues: List[Dict[str, Any]], *, default_gain_db: Optional[float] = None) -> List[Dict[str, Any]]:
    """Build entry, progressive story-beat, and optional soft cutaway exit SFX events."""
    exit_enabled = os.environ.get("SFX_EXIT_ENABLED", "0").strip().lower() in ("1", "true", "yes", "on")
    base_gain = default_gain_db if default_gain_db is not None else resolve_adaptive_gain_db()
    events: List[Dict[str, Any]] = []
    for cue in cues or []:
        if not isinstance(cue, dict):
            continue
        start = max(0.0, float(cue.get("start_offset", 0.0) or 0.0))
        duration = float(cue.get("duration", 0.0) or 0.0)
        style = str(cue.get("style") or "").strip().lower()
        raw_beats = cue.get("beats") if isinstance(cue.get("beats"), list) else []

        entry_intent = str(cue.get("sfx") or STYLE_DEFAULT_SFX.get(style) or "whoosh").strip() or "whoosh"
        first_beat_near_start = None
        for beat in raw_beats:
            if not isinstance(beat, dict):
                continue
            try:
                off = float(beat.get("offset_sec"))
            except (TypeError, ValueError):
                continue
            if 0.0 <= off <= 0.35 and str(beat.get("sfx") or "").strip():
                first_beat_near_start = beat
                entry_intent = str(beat.get("sfx")).strip()
                break

        entry: Dict[str, Any] = {
            "t": round(max(0.0, start - 0.08), 3),
            "sfx": entry_intent,
        }
        if default_gain_db is not None:
            entry["gain_db"] = base_gain
        events.append(entry)

        # Schedule per-beat SFX for progressive story beats (offset_sec > 0.35s)
        for beat in raw_beats:
            if not isinstance(beat, dict) or beat is first_beat_near_start:
                continue
            beat_sfx = str(beat.get("sfx") or "").strip()
            if not beat_sfx:
                continue
            try:
                off = float(beat.get("offset_sec"))
            except (TypeError, ValueError):
                continue
            if not math.isfinite(off) or off <= 0.35:
                continue
            if duration > 0 and off >= duration - 0.15:
                continue
            is_micro = str(beat.get("kind") or "").strip().lower() == "micro"
            beat_ev: Dict[str, Any] = {
                "t": round(max(0.0, start + off - 0.06), 3),
                "sfx": beat_sfx,
            }
            if is_micro:
                if default_gain_db is not None:
                    beat_ev["gain_db"] = round(base_gain - 2.5, 2)
                else:
                    beat_ev["gain_offset_db"] = -2.5
            elif default_gain_db is not None:
                beat_ev["gain_db"] = base_gain
            events.append(beat_ev)

        if exit_enabled and str(cue.get("mode") or "cutaway") == "cutaway" and duration >= 2.5:
            events.append({
                "t": round(max(0.0, start + duration - 0.12), 3),
                "sfx": "whoosh",
                "gain_db": round(base_gain - 6.0, 2),
            })
    return events


def _render_sfx_track(clips: List[Dict[str, Any]], total_duration: float, out_wav: str) -> bool:
    os.makedirs(os.path.dirname(os.path.abspath(out_wav)), exist_ok=True)
    args = ["ffmpeg", "-y", "-f", "lavfi", "-i", f"anullsrc=r=48000:cl=stereo:d={total_duration:.3f}"]
    filters = []
    use_jitter = _pitch_jitter_enabled()
    seen_counts: Dict[str, int] = {}
    for idx, clip in enumerate(clips, start=1):
        args += ["-i", clip["path"]]
        ms = int(round(max(0.0, float(clip.get("t", 0.0))) * 1000))
        gain = float(clip.get("gain_db", -12.0))
        intent = str(clip.get("intent") or clip.get("sfx") or "")
        occ = seen_counts.get(intent, 0)
        seen_counts[intent] = occ + 1
        pitch_prefix = ""
        if use_jitter and intent and occ > 0:
            factor = _PITCH_VARIANTS[occ % len(_PITCH_VARIANTS)]
            if factor != 1.0:
                pitch_prefix = f"asetrate={48000.0 * factor:.1f},aresample=48000,"
        filters.append(f"[{idx}:a]{pitch_prefix}volume={gain}dB,adelay={ms}|{ms}[s{idx}]")
    mix_inputs = "[0:a]" + "".join(f"[s{i}]" for i in range(1, len(clips) + 1))
    filters.append(
        f"{mix_inputs}amix=inputs={len(clips) + 1}:duration=first:normalize=0:dropout_transition=0,"
        "alimiter=limit=0.95[aout]"
    )
    args += [
        "-filter_complex", ";".join(filters),
        "-map", "[aout]", "-ar", "48000", "-ac", "2", "-c:a", "pcm_s16le", out_wav,
    ]
    try:
        proc = subprocess.run(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120)
        return proc.returncode == 0 and os.path.isfile(out_wav) and os.path.getsize(out_wav) > 44
    except Exception:
        return False


def build_sfx_track(
    events: List[Dict[str, Any]],
    total_duration: float,
    out_wav: str,
    *,
    speech_mean_db: Optional[float] = None,
) -> Dict[str, Any]:
    """Build a de-duplicated SFX track plus a measurable report next to it."""
    requested = len(events or [])
    default_gain = resolve_adaptive_gain_db(speech_mean_db)
    report: Dict[str, Any] = {
        "ok": False,
        "path": None,
        "events_requested": requested,
        "events_placed": 0,
        "tiers_used": {},
        "dropped_duplicates": 0,
        "lufs_target": -14,
        "speech_mean_db": speech_mean_db,
        "resolved_gain_db": default_gain,
        "events": [],
    }
    report_path = os.path.join(os.path.dirname(os.path.abspath(out_wav or ".")), "sfx_report.json")
    if not smart_sfx_enabled():
        report["reason"] = "disabled"
        try:
            os.makedirs(os.path.dirname(os.path.abspath(out_wav or ".")), exist_ok=True)
            with open(report_path, "w", encoding="utf-8") as f:
                json.dump(report, f, indent=2)
        except Exception:
            pass
        return report
    try:
        try:
            total_duration = max(0.1, float(total_duration or 0.1))
        except (TypeError, ValueError):
            total_duration = 20.0

        kept: List[Dict[str, Any]] = []
        dropped = 0
        for ev in sorted(
            (e for e in (events or []) if isinstance(e, dict)),
            key=lambda e: float(e.get("t", 0.0) or 0.0),
        ):
            try:
                t = max(0.0, float(ev.get("t", 0.0) or 0.0))
            except (TypeError, ValueError):
                continue
            sfx = str(ev.get("sfx") or "").strip()
            if not sfx:
                continue
            if any(abs(t - float(k["t"])) < 0.25 for k in kept):
                dropped += 1
                continue
            try:
                if "gain_db" in ev:
                    gain = float(ev["gain_db"])
                else:
                    gain = round(default_gain + float(ev.get("gain_offset_db", 0.0) or 0.0), 2)
            except (TypeError, ValueError):
                gain = default_gain
            kept.append({"t": t, "sfx": sfx, "gain_db": gain})
        report["dropped_duplicates"] = dropped

        clips: List[Dict[str, Any]] = []
        tiers: Dict[str, int] = {}
        placed_events: List[Dict[str, Any]] = []
        variant_counts: Dict[str, int] = {}
        for ev in kept:
            occ = variant_counts.get(ev["sfx"], 0)
            variant_counts[ev["sfx"]] = occ + 1
            if occ > 0:
                try:
                    res = resolve_sfx(ev["sfx"], variant_idx=occ)
                except TypeError:
                    res = resolve_sfx(ev["sfx"])
            else:
                res = resolve_sfx(ev["sfx"])
            if not res or not res.get("path"):
                continue
            tier = str(res.get("tier") or "unknown")
            tiers[tier] = tiers.get(tier, 0) + 1
            clips.append({
                "path": res["path"],
                "t": ev["t"],
                "gain_db": ev["gain_db"],
                "intent": ev["sfx"],
            })
            placed_events.append({"t": ev["t"], "sfx": ev["sfx"], "tier": tier, "gain_db": ev["gain_db"]})
        report["events_placed"] = len(clips)
        report["tiers_used"] = tiers
        report["events"] = placed_events
        if clips and _render_sfx_track(clips, total_duration, out_wav):
            report["ok"] = True
            report["path"] = out_wav
            report["duration_sec"] = round(total_duration, 3)
        else:
            report["reason"] = "no_resolved_sfx" if not clips else "ffmpeg_failed"
    except Exception as exc:
        report["ok"] = False
        report["reason"] = str(exc)[:200]
    try:
        if out_wav:
            os.makedirs(os.path.dirname(os.path.abspath(out_wav)), exist_ok=True)
            with open(report_path, "w", encoding="utf-8") as f:
                json.dump(report, f, indent=2)
    except Exception:
        pass
    return report


def mix_sfx_into_video(
    video_path: str, events: List[Dict[str, Any]], output_path: Optional[str] = None
) -> bool:
    """Mix an SFX track into a finished video with -c:v copy (fail-open)."""
    if not smart_sfx_enabled():
        return False
    if not video_path or not os.path.isfile(video_path):
        return False
    tmp_dir = tempfile.mkdtemp(prefix="sfx-video-")
    try:
        duration = _probe_duration(video_path)
        if duration <= 0:
            return False
        sfx_wav = os.path.join(tmp_dir, "sfx_track.wav")
        speech_mean_db = _measure_speech_mean_db(video_path)
        if speech_mean_db is not None:
            report = build_sfx_track(events, duration, sfx_wav, speech_mean_db=speech_mean_db)
        else:
            report = build_sfx_track(events, duration, sfx_wav)
        report_source = os.path.join(tmp_dir, "sfx_report.json")
        persist_path = os.path.join(
            os.path.dirname(os.path.abspath(video_path)),
            f"sfx_report_{os.path.splitext(os.path.basename(video_path))[0]}.json",
        )
        try:
            if os.path.isfile(report_source):
                shutil.copyfile(report_source, persist_path)
        except Exception:
            pass
        if not report.get("ok") or not report.get("path") or not os.path.isfile(sfx_wav):
            return False
        same_target = not output_path or os.path.abspath(output_path) == os.path.abspath(video_path)
        target = output_path or video_path
        out_tmp = os.path.join(tmp_dir, "mixed.mp4") if same_target else target
        os.makedirs(os.path.dirname(os.path.abspath(out_tmp)), exist_ok=True)
        cmd = [
            "ffmpeg", "-y", "-i", video_path, "-i", sfx_wav,
            "-filter_complex", "[0:a][1:a]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95:attack=2:release=40[a]",
            "-map", "0:v:0?", "-map", "[a]",
            "-c:v", "copy", "-c:a", "aac", "-b:a", "192k",
            "-movflags", "+faststart", out_tmp,
        ]
        proc = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=180)
        if proc.returncode != 0 or not os.path.isfile(out_tmp) or os.path.getsize(out_tmp) < 1024:
            return False
        if same_target:
            os.replace(out_tmp, video_path)
        return True
    except Exception:
        return False
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)
