import os
import sys
import time
import json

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

HOOK_PATHS = [
    os.path.join("output", "latest_agent_hook.json"),
    os.path.join("backend", "output", "latest_agent_hook.json"),
    os.path.join(os.path.dirname(__file__), "output", "latest_agent_hook.json"),
    os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "output", "latest_agent_hook.json"))
]


def auto_curate_hypit_clip(output_dir: str):
    bp_path = os.path.join(output_dir, "hypit_blueprint.json")
    tr_path = os.path.join(output_dir, "agent_transcript_ready.json")
    ov_path = os.path.join(output_dir, "agent_clips_override.json")
    if os.path.exists(ov_path) or not os.path.exists(tr_path):
        return
    
    # 1. Read studio parameters from environment
    target_clips = int(os.environ.get("CLIP_TARGET_MIN") or os.environ.get("CLIP_TARGET_MAX") or "1")
    min_secs = float(os.environ.get("CLIP_MIN_SECONDS") or "60.0")
    max_secs = float(os.environ.get("CLIP_MAX_SECONDS") or "90.0")
    topic_focus = os.environ.get("TOPIC_FOCUS", "").strip()
    curation_focus = os.environ.get("CURATION_FOCUS", "").strip()

    blueprint_title = ""
    if os.path.exists(bp_path):
        try:
            with open(bp_path, "r", encoding="utf-8") as bpf:
                bp = json.load(bpf)
            blueprint_title = bp.get("meta", {}).get("title", "")
        except Exception:
            pass

    if not blueprint_title and topic_focus:
        blueprint_title = topic_focus

    with open(tr_path, "r", encoding="utf-8") as trf:
        tr_data = json.load(trf)
    segments = tr_data.get("segments", [])
    if not segments:
        return

    # Helper to find a continuous segment window that fulfills [min_secs, max_secs]
    def extract_window(start_idx, title_label, default_hook_emoji="🔥"):
        if start_idx >= len(segments):
            return None
        start_time = round(segments[start_idx].get("start", 0.0), 2)
        end_time = start_time
        
        for i in range(start_idx, len(segments)):
            seg = segments[i]
            s_end = round(seg.get("end", start_time + min_secs), 2)
            dur = s_end - start_time
            if dur >= min_secs:
                end_time = s_end
                text = (seg.get("text") or "").strip()
                if text.endswith((".", "!", "?")) or dur >= (min_secs + max_secs) / 2:
                    break
            if dur >= max_secs:
                end_time = s_end
                break

        # If video is shorter than min_secs, take all available
        if end_time - start_time < min_secs:
            end_time = round(segments[-1].get("end", start_time + min_secs), 2)

        hook_text = (segments[start_idx].get("text") or "").strip()
        if len(segments) > start_idx + 1 and len(hook_text.split()) < 7:
            hook_text += " " + (segments[start_idx + 1].get("text") or "").strip()

        # Build punchy hook headline from actual spoken hook
        first_sentence = hook_text.split(".")[0].split("?")[0].strip()
        hook_words = first_sentence.split()
        if len(hook_words) > 7:
            derived_headline = " ".join(hook_words[:6])
        else:
            derived_headline = first_sentence
        if not derived_headline:
            derived_headline = title_label or "Must Watch Momen"

        clean_title = title_label or tr_data.get("video_title") or "Viral Highlight"
        return {
            "start": start_time,
            "end": end_time,
            "title": clean_title,
            "hook": hook_text,
            "viral_hook_text": f"{derived_headline[:28]} {default_hook_emoji}",
            "video_title_for_youtube_short": f"{clean_title} #Shorts",
            "reasoning": f"Curated {round(end_time - start_time, 1)}s window ({start_time}s-{end_time}s) matching Studio target [{int(min_secs)}-{int(max_secs)}s].",
            "virality_score": 98
        }

    # Find candidate starting points based on topic_focus and hook strength
    keywords = [w.lower() for w in topic_focus.split() if len(w) > 2]
    keywords.extend(["masalah", "problem", "solusi", "solution", "bingung", "kunci", "kontrol", "fokus", "tips", "rahasia", "sukses"])
    
    scored_starts = []
    for idx, seg in enumerate(segments):
        txt = (seg.get("text") or "").lower()
        score = 0
        for kw in keywords:
            if kw in txt:
                score += 3
        if any(h in txt for h in ["kalo lu", "kalau lu", "ingat", "pernah", "kenapa", "gimana", "jangan"]):
            score += 2
        scored_starts.append((score, idx))

    scored_starts.sort(key=lambda x: x[0], reverse=True)

    clips_to_submit = []
    used_ranges = []

    for score, s_idx in scored_starts:
        if len(clips_to_submit) >= target_clips:
            break
        # Avoid overlapping with already selected windows
        s_time = round(segments[s_idx].get("start", 0.0), 2)
        if any(abs(s_time - ur[0]) < min_secs for ur in used_ranges):
            continue

        title_label = blueprint_title or ("Solusi & Kunci Utama" if "solution" in topic_focus.lower() else "Viral Hook Highlight")
        clip = extract_window(s_idx, title_label, "💡" if "solution" in topic_focus.lower() else "🔥")
        if clip:
            clips_to_submit.append(clip)
            used_ranges.append((clip["start"], clip["end"]))

    # Fallback to opening if no scored window found
    if not clips_to_submit:
        clip_fallback = extract_window(0, blueprint_title or "Viral Hook Highlight", "🔥")
        if clip_fallback:
            clips_to_submit.append(clip_fallback)

    # Strictly enforce user target_clips count
    clips_to_submit = clips_to_submit[:target_clips]

    try:
        import agent_hook
        agent_hook.submit_agent_clips(output_dir, clips_to_submit)
        print(f"✨ [AUTO-CURATOR] Successfully injected {len(clips_to_submit)} studio-aligned clip(s) for {os.path.basename(output_dir)} (Target: {target_clips}, Duration: {min_secs}-{max_secs}s)", flush=True)
    except Exception as e:
        print(f"⚠️ [AUTO-CURATOR] Injection error: {e}", flush=True)


def main():
    continuous = "--continuous" in sys.argv or "--continous" in sys.argv or "-c" in sys.argv
    start_time = time.time()
    last_seen_ts = start_time - 1.0
    timeout = 1200
    start_loop = time.time()

    mode_str = "CONTINUOUS" if continuous else "ONE-SHOT"
    print(f"[WATCHER] Watching for transcript hooks ({mode_str}) updated after {start_time:.2f}...", flush=True)

    while continuous or (time.time() - start_loop < timeout):
        for hook_path in HOOK_PATHS:
            if os.path.exists(hook_path):
                try:
                    mtime = os.path.getmtime(hook_path)
                    if mtime >= last_seen_ts:
                        with open(hook_path, "r", encoding="utf-8") as f:
                            data = json.load(f)
                        ts = data.get("timestamp", 0)
                        if ts > last_seen_ts:
                            last_seen_ts = ts
                            print(f"TRIGGER_HOOK_DETECTED: {json.dumps(data)}", flush=True)
                            out_dir = data.get("output_dir")
                            if out_dir and os.path.exists(out_dir):
                                auto_curate_hypit_clip(out_dir)
                            if not continuous:
                                sys.exit(0)
                except Exception:
                    pass
        time.sleep(1.0)

    if not continuous:
        print("Watcher timed out.")
        sys.exit(1)


if __name__ == "__main__":
    main()

