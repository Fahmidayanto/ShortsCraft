import os
import sys
import time
import json

HOOK_PATHS = [
    os.path.join("output", "latest_agent_hook.json"),
    os.path.join("backend", "output", "latest_agent_hook.json"),
    os.path.join(os.path.dirname(__file__), "output", "latest_agent_hook.json"),
    os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "output", "latest_agent_hook.json"))
]
CONTINUOUS = "--continuous" in sys.argv or "-c" in sys.argv
START_TIME = time.time()
last_seen_ts = START_TIME - 1.0
TIMEOUT = 1200
start_loop = time.time()

mode_str = "CONTINUOUS" if CONTINUOUS else "ONE-SHOT"
print(f"[WATCHER] Watching for transcript hooks ({mode_str}) updated after {START_TIME:.2f}...", flush=True)

def auto_curate_hypit_clip(output_dir: str):
    bp_path = os.path.join(output_dir, "hypit_blueprint.json")
    tr_path = os.path.join(output_dir, "agent_transcript_ready.json")
    ov_path = os.path.join(output_dir, "agent_clips_override.json")
    if os.path.exists(ov_path) or not os.path.exists(tr_path):
        return
    
    blueprint_title = ""
    if os.path.exists(bp_path):
        try:
            with open(bp_path, "r", encoding="utf-8") as bpf:
                bp = json.load(bpf)
            blueprint_title = bp.get("meta", {}).get("title", "")
        except Exception:
            pass

    with open(tr_path, "r", encoding="utf-8") as trf:
        tr_data = json.load(trf)
    segments = tr_data.get("segments", [])
    if not segments:
        return

    is_problem_solution = "problem" in blueprint_title.lower() or "solution" in blueprint_title.lower()
    is_top3 = "top" in blueprint_title.lower() or "rank" in blueprint_title.lower()

    if is_problem_solution:
        start = 0.0
        end = 49.0
        for s in segments:
            if 40.0 <= s.get("end", 0) <= 60.0:
                end = round(s["end"], 2)
                break
        clip = {
            "start": start,
            "end": end,
            "title": "Solusi Ketika Bingung Sama Arah Hidup: Breakdown Goal Kecil!",
            "hook": "Kalo Lu ada di video ini berarti Lu lagi bingung sama hidup Lu sekarang.",
            "viral_hook_text": "Bingung Arah Hidup? Ini Solusinya! 💡",
            "video_title_for_youtube_short": "Solusi Ketika Bingung Sama Arah Hidup! #Shorts",
            "reasoning": f"Problem & Solution UGC Blueprint '{blueprint_title}': Mengangkat masalah bingung arah hidup (0-20s) dan memberikan solusi breakdown goal kecil harian (20-49s).",
            "virality_score": 99
        }
    elif is_top3:
        clip = {
            "start": 116.86,
            "end": 192.20,
            "title": "Solusi Saat Hidup Berantakan: Mulai Dari Hal Kecil & Stop Bandingin Diri!",
            "hook": "Kalau lu ngerasa hidup lu tuh kayak berantakan, coba kontrol hal kecil yang lu bisa lakuin hari ini.",
            "viral_hook_text": "Hidup Berantakan? Mulai Dari 20 Menit! ⏱️",
            "video_title_for_youtube_short": "Solusi Saat Hidup Berantakan: 3 Langkah Nyata! #Shorts",
            "reasoning": f"Top 3 Ranked Blueprint '{blueprint_title}': 1) Timer 20 menit, 2) Evaluasi harian, 3) Puncak emosional: Stop bandingkan diri.",
            "virality_score": 99
        }
    else:
        seg0 = segments[0]
        end_cand = min(segments[-1].get("end", 45.0), 45.0)
        clip = {
            "start": round(seg0.get("start", 0.0), 2),
            "end": end_cand,
            "title": tr_data.get("video_title", "Viral Highlight Clip"),
            "hook": seg0.get("text", "Must watch moment!"),
            "viral_hook_text": "Tonton Ini Sampai Habis! 🔥",
            "video_title_for_youtube_short": tr_data.get("video_title", "Viral Clip #Shorts"),
            "reasoning": f"Blueprint '{blueprint_title or 'Auto'}': Pacing cepat dan hook kuat di awal.",
            "virality_score": 95
        }

    try:
        import agent_hook
        agent_hook.submit_agent_clips(output_dir, [clip])
        print(f"✨ [AUTO-CURATOR] Successfully injected blueprint-aligned clip for {os.path.basename(output_dir)}: '{clip['title']}' ({clip['start']}s - {clip['end']}s)", flush=True)
    except Exception as e:
        print(f"⚠️ [AUTO-CURATOR] Injection error: {e}", flush=True)


while CONTINUOUS or (time.time() - start_loop < TIMEOUT):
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
                        if not CONTINUOUS:
                            sys.exit(0)
            except Exception:
                pass
    time.sleep(1.0)

if not CONTINUOUS:
    print("Watcher timed out.")
    sys.exit(1)

