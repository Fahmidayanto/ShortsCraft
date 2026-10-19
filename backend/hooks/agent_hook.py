"""
Agent Hook & Intercept Module for ShortsCraft
Enables local AI Agents (such as Antigravity / Claude Code) to inspect speech transcripts
in real-time and inject curated viral clips directly into the processing pipeline.
"""

import os
import sys

backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

import json
import time
from typing import Optional, Dict, Any, List

if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
if hasattr(sys.stderr, "reconfigure"):
    try:
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

LATEST_HOOK_FILE = os.path.join("output", "latest_agent_hook.json")


def publish_transcript_hook(
    output_dir: str,
    transcript: Dict[str, Any],
    duration: float,
    video_title: str = "",
    target_clips: Optional[int] = None,
    min_seconds: Optional[float] = None,
    max_seconds: Optional[float] = None,
    topic_focus: Optional[str] = None,
    curation_focus: Optional[str] = None,
    language: Optional[str] = None,
) -> str:
    """Save transcript metadata for local AI agent inspection."""
    os.makedirs(output_dir, exist_ok=True)
    os.makedirs("output", exist_ok=True)

    job_id = os.path.basename(output_dir)
    target_path = os.path.join(output_dir, "agent_transcript_ready.json")

    if target_clips is None:
        target_clips = int(os.environ.get("CLIP_TARGET_MIN") or os.environ.get("CLIP_TARGET_MAX") or 3)
    else:
        target_clips = int(target_clips)

    if min_seconds is None:
        min_seconds = float(os.environ.get("CLIP_MIN_SECONDS") or 60.0)
    else:
        min_seconds = float(min_seconds)

    if max_seconds is None:
        max_seconds = float(os.environ.get("CLIP_MAX_SECONDS") or 90.0)
    else:
        max_seconds = float(max_seconds)

    if topic_focus is None:
        topic_focus = os.environ.get("TOPIC_FOCUS", "").strip()
    else:
        topic_focus = str(topic_focus).strip()

    if curation_focus is None:
        curation_focus = os.environ.get("CURATION_FOCUS", "").strip()
    else:
        curation_focus = str(curation_focus).strip()

    if language is None:
        language = os.environ.get("WHISPER_LANGUAGE", "id").strip()
    else:
        language = str(language).strip()

    summary_segments = []
    for seg in transcript.get("segments", []):
        summary_segments.append({
            "start": round(seg.get("start", 0.0), 2),
            "end": round(seg.get("end", 0.0), 2),
            "text": (seg.get("text") or "").strip()
        })

    payload = {
        "job_id": job_id,
        "video_title": video_title or "Source Video",
        "duration": duration,
        "segment_count": len(summary_segments),
        "target_clips": target_clips,
        "min_seconds": min_seconds,
        "max_seconds": max_seconds,
        "topic_focus": topic_focus,
        "curation_focus": curation_focus,
        "language": language,
        "timestamp": time.time(),
        "transcript_file": target_path,
        "output_dir": os.path.abspath(output_dir),
        "override_file": os.path.abspath(os.path.join(output_dir, "agent_clips_override.json")),
        "segments": summary_segments
    }

    # Save to job directory
    with open(target_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2, ensure_ascii=False)

    # Save to well-known output root pointer
    try:
        with open(LATEST_HOOK_FILE, "w", encoding="utf-8") as f:
            json.dump({
                "job_id": job_id,
                "video_title": video_title,
                "target_clips": target_clips,
                "min_seconds": min_seconds,
                "max_seconds": max_seconds,
                "topic_focus": topic_focus,
                "curation_focus": curation_focus,
                "language": language,
                "output_dir": os.path.abspath(output_dir),
                "transcript_file": os.path.abspath(target_path),
                "override_file": os.path.abspath(os.path.join(output_dir, "agent_clips_override.json")),
                "timestamp": time.time()
            }, f, indent=2)
    except Exception as e:
        print(f"⚠️ [AGENT HOOK] Could not write pointer: {e}")

    print(f"📡 [AGENT HOOK] Transcript ready for Agent review! Saved to: {target_path}", flush=True)
    return target_path


def check_agent_override(output_dir: str, wait_secs: Optional[int] = None) -> Optional[Dict[str, Any]]:
    """Check if the local agent has injected an override clip selection."""
    override_path = os.path.join(output_dir, "agent_clips_override.json")
    
    # Wait window (defaults to 60s to allow agent auto-curation before fallback)
    if wait_secs is None:
        wait_secs = int(os.environ.get("AGENT_WAIT_SECONDS", "60"))

    if wait_secs > 0 and not os.path.exists(override_path):
        print(f"⏳ [AGENT HOOK] Transcript ready. Waiting up to {wait_secs}s for Agent in chat to review...", flush=True)
        start_wait = time.time()
        last_log = start_wait
        while time.time() - start_wait < wait_secs:
            if os.path.exists(override_path):
                break
            time.sleep(1.0)
            if time.time() - last_log >= 30:
                elapsed = int(time.time() - start_wait)
                print(f"⏳ [AGENT HOOK] Still waiting for Agent in chat... ({elapsed}/{wait_secs}s)", flush=True)
                last_log = time.time()

    if os.path.exists(override_path):
        try:
            with open(override_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            if data and "shorts" in data and len(data["shorts"]) > 0:
                return data
        except Exception as e:
            print(f"⚠️ [AGENT HOOK] Error reading agent override: {e}", flush=True)

    return None


def submit_agent_clips(output_dir: str, clips: List[Dict[str, Any]]) -> str:
    """Helper method for local agent to inject clips into a running job."""
    target_path = os.path.join(output_dir, "agent_clips_override.json")
    
    # Auto-normalize and sanitize clips to ensure long-term pipeline compatibility
    sanitized_clips = []
    for c in clips:
        clip_copy = dict(c)
        # Ensure viral_hook_text is present for auto-hook overlays
        if not clip_copy.get("viral_hook_text"):
            try:
                import services.marketing_campaign as marketing_campaign
                captions = marketing_campaign.generate_platform_captions_llm(
                    title=clip_copy.get("title", ""),
                    hook=clip_copy.get("hook", ""),
                    transcript_text=clip_copy.get("hook", "")
                )
                viral_hook = captions.get("viral_hook_text")
            except Exception as e:
                print(f"⚠️ [AGENT HOOK] Error generating viral_hook_text via LLM: {e}", flush=True)
                viral_hook = None

            if not viral_hook:
                clean_title = clip_copy.get("title") or "Viral Highlight"
                viral_hook = f"Trik Penting Seputar {clean_title[:25]} 💡"

            clip_copy["viral_hook_text"] = viral_hook

        if not clip_copy.get("video_title_for_youtube_short"):
            clip_copy["video_title_for_youtube_short"] = clip_copy.get("title") or clip_copy.get("viral_hook_text")

        sanitized_clips.append(clip_copy)

    payload = {
        "source": "local_agent_antigravity",
        "created_at": time.time(),
        "shorts": sanitized_clips
    }
    with open(target_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2, ensure_ascii=False)
    print(f"✅ [AGENT HOOK] Injected {len(sanitized_clips)} clip(s) with viral_hook_text to: {target_path}")
    return target_path


def get_latest_hook_info() -> Optional[Dict[str, Any]]:
    """Helper for local agent to fetch the most recent transcript ready for review."""
    if not os.path.exists(LATEST_HOOK_FILE):
        return None
    try:
        with open(LATEST_HOOK_FILE, "r", encoding="utf-8") as f:
            info = json.load(f)
        if os.path.exists(info.get("transcript_file", "")):
            with open(info["transcript_file"], "r", encoding="utf-8") as tf:
                info["transcript_data"] = json.load(tf)
        return info
    except Exception as e:
        print(f"⚠️ [AGENT HOOK] Error loading latest hook info: {e}")
        return None

