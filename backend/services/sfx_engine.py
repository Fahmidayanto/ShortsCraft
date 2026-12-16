"""Smart SFX 3-tier engine: local real foley -> Openverse CC0 -> earshot synth.

Every function is fail-open: a missing library, offline network, or missing
synth tool never raises into the render pipeline.
"""

import hashlib
import json
import os
import re
import shutil
import subprocess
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
        "openverse_query": "paper fold crisp",
        "earshot_prompt": "crisp paper fold",
    },
    "clay_pop": {
        "keywords": ["pop", "bubble", "clay", "squish", "bloop"],
        "openverse_query": "soft pop bubble",
        "earshot_prompt": "soft playful pop",
    },
    "ink_scratch": {
        "keywords": ["pen", "ink", "scratch", "write", "writing", "brush"],
        "openverse_query": "pen writing paper",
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
}

AUDIO_EXTS = (".wav", ".mp3", ".ogg", ".m4a", ".flac", ".aac")


def smart_sfx_enabled() -> bool:
    return os.environ.get("ENABLE_SMART_SFX", "0").strip().lower() in ("1", "true", "yes")


def _output_root() -> str:
    return os.path.realpath(os.environ.get("OUTPUT_DIR") or OUTPUT_DEFAULT)


def cache_dir() -> str:
    raw = os.environ.get("SFX_CACHE_DIR", "").strip()
    path = raw or os.path.join(_output_root(), ".sfx_cache")
    os.makedirs(path, exist_ok=True)
    return path


def library_dir() -> str:
    return os.environ.get("SFX_LIBRARY_DIR", "").strip()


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


def _tier1_local_foley(intent: str, max_duration: float) -> Optional[Dict[str, Any]]:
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
    path = scored[0][2]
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
            params={"q": query, "category": "sound_effect", "license": "cc0", "page_size": 8},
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
                dur = float(item.get("duration") or 0)
            except (TypeError, ValueError):
                dur = 0.0
            if dur > 4.0:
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


def _tier3_earshot(intent: str, tmp_dir: str) -> Optional[Dict[str, Any]]:
    info = _intent_info(intent)
    prompt = info.get("earshot_prompt") or str(intent).replace("_", " ")
    bin_path = os.environ.get("EARSHOT_BIN", "earshot").strip() or "earshot"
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


def resolve_sfx(intent: str, *, max_duration: float = 2.5) -> Optional[Dict[str, Any]]:
    """Resolve an intent through cache -> local foley -> Openverse -> earshot."""
    try:
        clean = str(intent or "whoosh").strip().lower() or "whoosh"
        cdir = cache_dir()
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
            found = _tier1_local_foley(clean, max_duration)
            if not found:
                found = _tier2_openverse(clean, max_duration, tmp_dir)
            if not found:
                found = _tier3_earshot(clean, tmp_dir)
            if not found or not found.get("path") or not os.path.isfile(found["path"]):
                return None
            _normalize_to_wav(found["path"], cache_wav, max_duration=max(max_duration, found.get("duration_sec") or 0))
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


def _render_sfx_track(clips: List[Dict[str, Any]], total_duration: float, out_wav: str) -> bool:
    os.makedirs(os.path.dirname(os.path.abspath(out_wav)), exist_ok=True)
    args = ["ffmpeg", "-y", "-f", "lavfi", "-i", f"anullsrc=r=48000:cl=stereo:d={total_duration:.3f}"]
    filters = []
    for idx, clip in enumerate(clips, start=1):
        args += ["-i", clip["path"]]
        ms = int(round(max(0.0, float(clip.get("t", 0.0))) * 1000))
        gain = float(clip.get("gain_db", -18.0))
        filters.append(f"[{idx}:a]volume={gain}dB,adelay={ms}|{ms}[s{idx}]")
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
    events: List[Dict[str, Any]], total_duration: float, out_wav: str
) -> Dict[str, Any]:
    """Build a de-duplicated SFX track plus a measurable report next to it."""
    requested = len(events or [])
    report: Dict[str, Any] = {
        "ok": False,
        "path": None,
        "events_requested": requested,
        "events_placed": 0,
        "tiers_used": {},
        "dropped_duplicates": 0,
        "lufs_target": -14,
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
        try:
            default_gain = float(os.environ.get("SFX_GAIN_DB", "-18") or "-18")
        except ValueError:
            default_gain = -18.0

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
                gain = float(ev.get("gain_db", default_gain))
            except (TypeError, ValueError):
                gain = default_gain
            kept.append({"t": t, "sfx": sfx, "gain_db": gain})
        report["dropped_duplicates"] = dropped

        clips: List[Dict[str, Any]] = []
        tiers: Dict[str, int] = {}
        placed_events: List[Dict[str, Any]] = []
        for ev in kept:
            res = resolve_sfx(ev["sfx"])
            if not res or not res.get("path"):
                continue
            tier = str(res.get("tier") or "unknown")
            tiers[tier] = tiers.get(tier, 0) + 1
            clips.append({"path": res["path"], "t": ev["t"], "gain_db": ev["gain_db"]})
            placed_events.append({"t": ev["t"], "sfx": ev["sfx"], "tier": tier})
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
        report = build_sfx_track(events, duration, sfx_wav)
        if not report.get("ok") or not report.get("path") or not os.path.isfile(sfx_wav):
            return False
        same_target = not output_path or os.path.abspath(output_path) == os.path.abspath(video_path)
        target = output_path or video_path
        out_tmp = os.path.join(tmp_dir, "mixed.mp4") if same_target else target
        os.makedirs(os.path.dirname(os.path.abspath(out_tmp)), exist_ok=True)
        cmd = [
            "ffmpeg", "-y", "-i", video_path, "-i", sfx_wav,
            "-filter_complex", "[0:a][1:a]amix=inputs=2:duration=first:normalize=0[a]",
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
