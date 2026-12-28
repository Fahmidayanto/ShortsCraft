import os
import sys
import time
import json
import subprocess
from typing import Optional

backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

import services.marketing_campaign as marketing_campaign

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


EXPLAINER_LATEST_HOOK_FILE = "latest_explainer_hook.json"
EXPLAINER_READY_FILE = "explainer_agent_ready.json"

ILLUSTRATION_SKILL_REFS = (
    ".agents/skills/bang-motion/SKILL.md",
    ".agents/skills/bang-motion/references/kartun-panggung.md",
    ".agents/skills/bang-motion/assets/starter-explainer-kartun.html",
    ".agents/skills/cinetic/SKILL.md",
    ".agents/skills/cinetic-studio/SKILL.md",
    ".agents/skills/motion-art-direction/SKILL.md",
    ".agents/skills/agency-visual-storyteller/SKILL.md",
    ".agents/skills/gsap-timeline/SKILL.md",
    ".agents/skills/gsap-animations/SKILL.md",
    ".agents/skills/animation-principles/SKILL.md",
    ".agents/skills/chart-animation/SKILL.md",
    ".agents/rules/watcher-illustration-quality.md",
    ".agents/instincts/motion-story-beats-and-object-illustration.md",
)

EXPLAINER_EXTRA_SKILL_REFS = (
    ".agents/skills/explainer-video/SKILL.md",
    ".agents/skills/animated-infographic/SKILL.md",
    ".agents/skills/threejs/SKILL.md",
    ".agents/skills/threejs-builder/SKILL.md",
    ".agents/skills/motion/SKILL.md",
    ".agents/skills/motion-design/SKILL.md",
    ".agents/skills/gsap-core/SKILL.md",
    ".agents/skills/gsap-timeline/SKILL.md",
    ".agents/skills/gsap-animations/SKILL.md",
    ".agents/skills/animate/SKILL.md",
)


def _print_illustration_skill_brief(is_explainer: bool = False) -> None:
    """Direct the waking agent to workspace character, art-direction & motion skills.

    Core character/art-direction skills and the offline GSAP motion pack are always
    printed. The explainer pack is printed only for Explainer Studio jobs.
    """
    print("   Skills (READ) : bang-motion (kartun-panggung + starter-explainer-kartun),", flush=True)
    print("                   cinetic + cinetic-studio, motion-art-direction, agency-visual-storyteller", flush=True)
    print(
        "   Motion Pack   : gsap-timeline, gsap-animations, animation-principles, chart-animation",
        flush=True,
    )
    if is_explainer:
        explainer_names = ", ".join(
            os.path.basename(os.path.dirname(ref)) for ref in EXPLAINER_EXTRA_SKILL_REFS
        )
        print(f"   Explainer Pack: {explainer_names}, cinetic-studio (scene joins + visual argument)", flush=True)
        print(
            "   3D Quality    : use createPhysicalWorld() + PhysicalMaterials (ACESFilmic + PCFSoftShadowMap "
            "+ getProceduralGrainTexture); for hero 3D assets use loadGLB('/core/runtime/glb-loader.js') "
            "with deterministic model.setTime(t) + model.registerBounds(stage, camera).",
            flush=True,
        )
        print(
            "   Motion Stack  : combine Three.js (3D/terrain/globe), GSAP timelines (deterministic seek), "
            "Motion easing/springs, and Remotion-grade composition discipline (safe areas, layered depth, "
            "staggered reveals, smooth cross-cuts).",
            flush=True,
        )
        print(
            "   Strict QA Bar : (1) sync ALL scenes to window.EXPLAINER_SCENES start/end with "
            "window.__EXPLAINER_USES_TIMELINE__=true (NEVER drop the last scene or freeze >2.5s); "
            "(2) rivers MUST be flat valley ribbon planes (NO cylindrical pipe TubeGeometry / sawtooth edges); "
            "(3) city pins MUST show surrounding buildings/streets/trees/windows (NO bare pins on empty hills); "
            "(4) bridges need deck+cables+railings, boats need bow+canopy, buildings need windows+rooftops, "
            "globes need continents+city lights; (5) measureText BEFORE strip fillRect (no overflow/partial clip) "
            "and NO duplicate place labels.",
            flush=True,
        )
    print(f"   Quality Rule  : {ILLUSTRATION_SKILL_REFS[-2]}", flush=True)
    print(f"   Story Instinct: {ILLUSTRATION_SKILL_REFS[-1]}", flush=True)
    print(
        "   Cinetic Craft : frame 0 already moving; exponential settle (no linear ramps / dead stops); "
        "before->contact->response on every action; 2 parallax depth planes; 1 subject + 1 short line "
        "(mute-legible at phone size, 8% edge margin); "
        + (
            "carry 1 visual anchor across scene joins + clean 1-1.5s ending hold."
            if is_explainer
            else "one world palette per clip; zero screen flash or redundant text plates."
        ),
        flush=True,
    )
    print(
        "   Char Standard : Story-Persona (NOT speaker face clone) with 1 Lead Persona per clip; "
        "keep outfit/hair/accessory continuity across cues & styles; 2-segment joint rig "
        "(charPos->charBody->arm*_sh->arm*_el->hand*) with follow-through; blink ~3.1s + pupil "
        "eye-tracking + brow/mouth emotion; context blocking (point/recoil/STOP gesture); "
        "textured layered hair; Space Grotesk 700; 3-5 word topic anchor_phrase; no CDN; "
        "Three.js only via opt-in offline style=three_3d (offline GSAP 3 tl).",
        flush=True,
    )
    print(
        "   Camera Rig    : wrap cutaway stage in <g id=\"camRig\">; deterministic per beat: "
        "hook 1.00x -> micro 1.05-1.08x -> object 1.15-1.20x (+-1.2deg) -> fast action 1.18-1.24x "
        "whip-pan -> punchline pull-back 1.00x + pulse +0.05x + decay shake 0.35s; "
        "pivot (540,960); cubic in-out; driven by OPENER.onSeek.",
        flush=True,
    )
    print(
        "   Story Beats   : NO visual spoilers (never dump all props at t=0); use end_anchor_phrase "
        "+ beats[{id,anchor_phrase,sfx,kind}] + beatAt(id,fb) so duration follows speech (up to 18s); "
        "max gap <=2.8s (add micro-beats); draw & animate real named objects/effects, not text boxes.",
        flush=True,
    )
    print(
        "   Mode Rhythm   : cutaway >=3.5s | overlay_card spatial >=1.5s | behind_head >=0.5s; "
        "max 2 cutaway in a row; rotate styles; no overlap face/behind-head text/subtitle.",
        flush=True,
    )


def _explainer_hook_root() -> str:
    env_dir = os.environ.get("OUTPUT_DIR", "").strip()
    if env_dir:
        return os.path.realpath(env_dir)
    try:
        from core.config import OUTPUT_DIR
        return os.path.realpath(OUTPUT_DIR)
    except Exception:
        return os.path.realpath(os.path.join(backend_dir, "..", "output"))


def _local_mirror_root() -> str:
    env_dir = os.environ.get("EXPLAINER_MIRROR_DIR", "").strip()
    if env_dir:
        return os.path.realpath(env_dir)
    return os.path.realpath(os.path.join(backend_dir, "output"))


def get_latest_explainer_hook_info(remote_target=None, output_root=None):
    """Read the newest Explainer Studio hook (remote Colab or local pointer)."""
    if remote_target and remote_target.get("mode") == "remote" and remote_target.get("url"):
        try:
            from . import agent_hook
        except (ImportError, ValueError):
            import hooks.agent_hook as agent_hook
        try:
            data = agent_hook._remote_request(
                "GET",
                f"{remote_target['url']}/api/explainer/agent-hook/latest",
                token=remote_target.get("token", ""),
                timeout=10.0,
                max_attempts=1,
            )
            if isinstance(data, dict) and data.get("job_id"):
                data["mode"] = "remote"
                data["remote_url"] = remote_target["url"]
                return data
        except FileNotFoundError:
            return None
        except Exception:
            return None
        return None

    root = output_root or _explainer_hook_root()
    try:
        from services import explainer_runner
        explainer_runner.touch_explainer_watcher_heartbeat()
    except Exception:
        pass
    pointer_path = os.path.join(root, EXPLAINER_LATEST_HOOK_FILE)
    if not os.path.isfile(pointer_path):
        return None
    try:
        with open(pointer_path, "r", encoding="utf-8") as f:
            pointer = json.load(f)
    except Exception:
        return None
    if not isinstance(pointer, dict) or not pointer.get("job_id"):
        return None
    job_id = str(pointer.get("job_id"))
    job_dir = str(pointer.get("output_dir") or "").strip() or os.path.join(root, f"explainer_{job_id}")
    data = dict(pointer)
    ready_path = os.path.join(job_dir, EXPLAINER_READY_FILE)
    if os.path.isfile(ready_path):
        try:
            with open(ready_path, "r", encoding="utf-8") as f:
                ready = json.load(f)
            if isinstance(ready, dict):
                data.update(ready)
        except Exception:
            pass
    try:
        from services import explainer_runner
        data["claimed"] = explainer_runner.is_explainer_review_active(job_dir)
        data["override_exists"] = explainer_runner._has_explainer_override(job_dir)
    except Exception:
        data.setdefault("claimed", False)
        data.setdefault("override_exists", False)
    data["job_id"] = job_id
    data["output_dir"] = job_dir
    data["mode"] = "local"
    return data


def should_handle_explainer_hook(info, watch_start_ts: float = 0.0) -> bool:
    if not isinstance(info, dict) or not info.get("job_id"):
        return False
    if info.get("claimed") or info.get("override_exists"):
        return False
    try:
        ts = float(info.get("timestamp") or 0.0)
    except (TypeError, ValueError):
        ts = 0.0
    return ts > float(watch_start_ts or 0.0)


def _claim_explainer_hook_locally(info) -> None:
    job_id = str(info.get("job_id") or "")
    out_dir = str(info.get("output_dir") or "").strip() or os.path.join(_explainer_hook_root(), f"explainer_{job_id}")
    try:
        from services import explainer_runner
        os.makedirs(out_dir, exist_ok=True)
        explainer_runner.claim_explainer_review(out_dir, claimed_by="antigravity", ttl_seconds=300.0)
    except Exception:
        pass


def handle_explainer_hook(info, remote_target=None) -> str:
    """Claim the Explainer hook, mirror it locally, and print the agent banner."""
    job_id = str(info.get("job_id") or "").strip()
    if not job_id:
        return ""
    remote_url = ""
    if remote_target and remote_target.get("mode") == "remote" and remote_target.get("url"):
        remote_url = remote_target["url"]
        try:
            from . import agent_hook
        except (ImportError, ValueError):
            import hooks.agent_hook as agent_hook
        try:
            agent_hook._remote_request(
                "POST",
                f"{remote_url}/api/explainer/agent-hook/claim/{job_id}",
                token=remote_target.get("token", ""),
                json_body={"claimed_by": "antigravity", "ttl_seconds": 300.0},
                timeout=10.0,
                max_attempts=1,
            )
        except Exception as exc:
            print(f"⚠️ [WATCHER] Explainer claim warning: {exc}", flush=True)
    else:
        _claim_explainer_hook_locally(info)

    mirror_root = _local_mirror_root()
    mirror_dir = os.path.join(mirror_root, f"explainer_{job_id}")
    os.makedirs(mirror_dir, exist_ok=True)
    mirror_path = os.path.join(mirror_dir, EXPLAINER_READY_FILE)
    payload = dict(info)
    if remote_url:
        payload["remote_url"] = remote_url
    try:
        with open(mirror_path, "w", encoding="utf-8") as f:
            json.dump(payload, f, indent=2, ensure_ascii=False)
    except Exception:
        pass

    mode_label = "COLAB" if remote_url else "LOCAL"
    print("\n" + "=" * 70, flush=True)
    print(f"📡 [WATCHER -> ANTIGRAVITY AGENT] New {mode_label} Explainer job ready for review!", flush=True)
    print(f"   Job ID       : {job_id}", flush=True)
    print(
        f"   Style        : {info.get('style_id', '')} "
        f"({info.get('aspect', '9:16')}, {info.get('duration_sec', 30)}s, {info.get('language', 'id')})",
        flush=True,
    )
    print(f"   Topic        : {info.get('topic', '')}", flush=True)
    print(f"   Local Mirror : {mirror_path}", flush=True)
    _print_illustration_skill_brief(is_explainer=True)
    print("=" * 70 + "\n", flush=True)
    return mirror_path


def motion_cues_enabled() -> bool:
    """Whether Groq Mode 1 should ask for motion cues.

    On by default: a curated clip without kinetic overlays is a plain clip.
    """
    raw = os.environ.get("ENABLE_GROQ_MOTION_CUES", "1").strip().lower()
    return raw not in ("0", "false", "off", "no")


def build_cue_timeline(segments, clip_start: float, clip_end: float, limit: int = 80) -> str:
    """Timestamped transcript lines, relative to the start of the clip.

    The model cannot place a cue on a second it cannot see, so every line
    carries the clip-local clock it is spoken on. A very dense clip can have
    more segments than the limit, so the head and the tail are kept: the
    opening carries the hook, the tail carries the punchline.
    """
    lines = []
    for seg in segments:
        text = (seg.get("text") or "").strip()
        if not text:
            continue
        try:
            start = float(seg.get("start", 0.0))
            end = float(seg.get("end", start))
        except (TypeError, ValueError):
            continue
        if end < clip_start or start > clip_end:
            continue
        rel_start = max(0.0, start - clip_start)
        rel_end = max(0.0, end - clip_start)
        lines.append(f"[{rel_start:.1f}-{rel_end:.1f}] {text}")

    if limit <= 0:
        return ""
    if len(lines) > limit:
        head = limit // 2
        tail = limit - head
        lines = lines[:head] + (lines[-tail:] if tail else [])
    return "\n".join(lines)


def auto_curate_hypit_clip(output_dir: str, source: str = "watcher_groq_fallback"):
    bp_path = os.path.join(output_dir, "hypit_blueprint.json")
    tr_path = os.path.join(output_dir, "agent_transcript_ready.json")
    ov_path = os.path.join(output_dir, "agent_clips_override.json")
    if not os.path.exists(tr_path):
        return
    if os.path.exists(ov_path):
        try:
            with open(ov_path, "r", encoding="utf-8") as ov_f:
                ov_data = json.load(ov_f)
            if ov_data.get("source") == "local_agent_antigravity" and len(ov_data.get("shorts", [])) > 0:
                print(f"🛡️ [AUTO-CURATOR] Skipping: already curated by Antigravity Agent.", flush=True)
                return
        except Exception:
            pass
    
    try:
        with open(tr_path, "r", encoding="utf-8") as trf:
            tr_data = json.load(trf)
    except Exception:
        return
    segments = tr_data.get("segments", [])
    if not segments:
        return

    # 1. Read studio parameters prioritizing tr_data
    target_clips = int(tr_data.get("target_clips") or os.environ.get("CLIP_TARGET_MIN") or os.environ.get("CLIP_TARGET_MAX") or 3)
    min_secs = float(tr_data.get("min_seconds") or os.environ.get("CLIP_MIN_SECONDS") or 60.0)
    max_secs = float(tr_data.get("max_seconds") or os.environ.get("CLIP_MAX_SECONDS") or 90.0)
    topic_focus = tr_data.get("topic_focus") if tr_data.get("topic_focus") is not None else os.environ.get("TOPIC_FOCUS", "").strip()
    curation_focus = tr_data.get("curation_focus") if tr_data.get("curation_focus") is not None else os.environ.get("CURATION_FOCUS", "").strip()
    lang = tr_data.get("detected_language") or tr_data.get("language") or "id"

    blueprint_title = ""
    bp_data = {}
    if os.path.exists(bp_path):
        try:
            with open(bp_path, "r", encoding="utf-8") as bpf:
                bp_data = json.load(bpf)
            blueprint_title = bp_data.get("meta", {}).get("title", "")
        except Exception:
            pass

    if not blueprint_title and topic_focus:
        blueprint_title = topic_focus

    # Check blueprint meta duration
    bp_meta = bp_data.get("meta", {}) if isinstance(bp_data, dict) else {}
    bp_duration = None
    if "duration" in bp_meta:
        try:
            bp_duration = float(bp_meta["duration"])
        except (ValueError, TypeError):
            pass

    # Detect if blueprint is Problem & Solution
    bp_script_text = " ".join(
        line.get("text", "") for line in bp_data.get("script", []) if isinstance(line, dict)
    )
    bp_text_check = " ".join([
        blueprint_title,
        str(bp_data.get("id", "")),
        str(bp_data.get("template_id", "")),
        str(bp_meta.get("title", "")),
        bp_script_text,
        topic_focus,
        curation_focus
    ]).lower()
    is_problem_solution = any(k in bp_text_check for k in ["problem", "solution", "solusi", "masalah"])

    # Target duration adjustment:
    # Durasi yang dipilih user di Studio (min_secs & max_secs) selalu dipatuhi.
    # Hanya jika bp_duration <= 35 dan user tidak menentukan min_seconds eksplisit, gunakan target durasi kompak (25-35 detik).
    if bp_duration is not None and bp_duration <= 35 and not tr_data.get("min_seconds"):
        min_secs = 25.0
        max_secs = 35.0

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

        # DO NOT CHOP first_sentence
        clean_title = title_label or tr_data.get("video_title") or "Viral Highlight"

        # Collect full spoken transcript text for this clip window
        window_segments = [
            s for s in segments[start_idx:]
            if s.get("end", 0.0) <= end_time + 1.5
        ]
        window_segs = [s.get("text", "").strip() for s in window_segments]
        window_transcript_text = " ".join(window_segs)

        # Mode 1 asks the same Groq call for kinetic cues, with the clip-local
        # clock so the model can place them on the second they are spoken.
        want_motion_cues = motion_cues_enabled()
        cue_timeline = (
            build_cue_timeline(window_segments, start_time, end_time) if want_motion_cues else ""
        )

        captions = marketing_campaign.generate_platform_captions_llm(
            clean_title, hook_text, transcript_text=window_transcript_text,
            blueprint_desc=topic_focus or blueprint_title, language=lang,
            motion_cues=want_motion_cues, cue_timeline=cue_timeline,
            cue_clip_duration=end_time - start_time,
        )

        viral_hook = captions.get("viral_hook_text")
        if not viral_hook:
            viral_hook = f"Trik Penting Seputar {clean_title[:25]} 💡"

        yt_title = captions.get("video_title_for_youtube_short")
        if not yt_title or yt_title == f"{clean_title} #Shorts":
            yt_title = f"{viral_hook} #Shorts" if viral_hook else f"{clean_title} #Shorts"

        clip = {
            "start": start_time,
            "end": end_time,
            "title": clean_title,
            "hook": hook_text,
            "viral_hook_text": viral_hook,
            "video_title_for_youtube_short": yt_title,
            "video_description_for_youtube": captions.get("video_description_for_youtube", ""),
            "video_description_for_tiktok": captions.get("video_description_for_tiktok", ""),
            "video_description_for_instagram": captions.get("video_description_for_instagram", ""),
            "reasoning": f"Curated {round(end_time - start_time, 1)}s window ({start_time}s-{end_time}s) matching Studio target [{int(min_secs)}-{int(max_secs)}s].",
            "virality_score": 98
        }

        # The cues stay raw here: submit_agent_clips() is the single gate that
        # sanitizes them against this clip's duration.
        raw_cues = captions.get("motion_cues")
        if want_motion_cues and isinstance(raw_cues, list) and raw_cues:
            clip["motion_cues"] = raw_cues

        return clip

    strong_transition_phrases = [
        "caranya gini", "caranya adalah", "solusinya gini", "solusinya adalah",
        "jadi solusinya", "kuncinya adalah", "tipsnya adalah", "ini caranya",
        "here is how", "here's how", "the solution is", "how to solve",
        "yang harus lu", "yang harus kamu", "yang perlu lu", "yang bisa lu",
        "kontrol hal kecil", "kontrol hal-hal kecil", "pasang timer", "set timer",
        "breakdown tugas", "pecah tugas", "langkah pertama", "step pertama",
        "cara ngatasin", "cara mengatasi", "jalan keluarnya", "jalan keluar",
        "mulai dari hal kecil", "fokus pada aksi", "aksi nyata"
    ]

    solution_keywords = [
        "solusi", "solusinya", "solution", "solve", "caranya", "cara", "tips", "trik", "trick",
        "aksi", "action", "actionable", "timer", "breakdown", "kontrol", "control",
        "hal kecil", "kunci", "kuncinya", "langkah", "step", "steps", "metode",
        "strategi", "teknik", "formula", "resep", "tahapan", "tahap", "lakukan", "lakuin",
        "praktek", "praktik", "coba", "mulai"
    ]

    hook_openers = [
        "kalo lu", "kalau lu", "ingat", "pernah", "kenapa", "gimana", "jangan",
        "tahukah kamu", "tau gak", "stop", "berhenti", "rahasia"
    ]

    scored_starts = []
    video_end_time = round(segments[-1].get("end", 0.0), 2)

    for idx, seg in enumerate(segments):
        s_time = round(seg.get("start", 0.0), 2)
        if video_end_time - s_time < min_secs * 0.6:
            continue

        # Window text covering the potential clip duration
        window_words = []
        w_dur = 0.0
        for w_i in range(idx, len(segments)):
            w_seg = segments[w_i]
            window_words.append(w_seg.get("text") or "")
            w_dur = round(w_seg.get("end", s_time) - s_time, 2)
            if w_dur >= max_secs:
                break
        window_text = " ".join(window_words).lower()
        seg_text = (seg.get("text") or "").lower()

        if is_problem_solution:
            score = 0
            has_direct_transition = any(p in seg_text for p in strong_transition_phrases)
            if has_direct_transition:
                score += 25

            for p in strong_transition_phrases:
                if p in window_text:
                    score += 10

            if "kontrol hal kecil" in window_text or "kontrol hal-hal kecil" in window_text:
                score += 15
            if "timer" in window_text:
                score += 10
            if "breakdown" in window_text:
                score += 10
            if "aksi" in window_text or "action" in window_text:
                score += 8
            if "tips" in window_text or "cara" in window_text:
                score += 6
            if "solusi" in window_text or "solution" in window_text:
                score += 8

            distinct_sol = sum(1 for kw in solution_keywords if kw in window_text)
            score += min(distinct_sol * 3, 20)

            # Mid-video solution bonus (minute 1-5 / 60s-360s)
            # Prioritizes deep solution segments over introductory complaints
            if 60.0 <= s_time <= 360.0 and distinct_sol >= 2:
                score += 25

            if any(h in seg_text for h in hook_openers) and distinct_sol >= 1:
                score += 5

            # Deprecate early intro (detik 0-60) if it lacks a concrete solution
            if s_time < 60.0:
                if distinct_sol < 2 and not has_direct_transition:
                    score = 0
                else:
                    score = max(0, score - 10)
        else:
            keywords = [w.lower() for w in topic_focus.split() if len(w) > 2]
            keywords.extend(["kunci", "fokus", "tips", "rahasia", "sukses", "penting", "menarik"])
            score = 0
            for kw in keywords:
                if kw in seg_text:
                    score += 4
                elif kw in window_text:
                    score += 2
            if any(h in seg_text for h in hook_openers):
                score += 4
            if len(seg_text.split()) >= 6:
                score += 2

        if score > 0:
            scored_starts.append((score, idx))

    scored_starts.sort(key=lambda x: x[0], reverse=True)

    def is_overlapping(start: float, end: float, ranges: list) -> bool:
        for r_start, r_end in ranges:
            if max(start, r_start) < min(end, r_end):
                return True
            if abs(start - r_start) < min_secs:
                return True
        return False

    base_title = blueprint_title or ("Solusi & Kunci Utama" if is_problem_solution else "Viral Hook Highlight")
    clips_to_submit = []
    used_ranges = []

    # 1. Primary extraction from scored starts
    for score, s_idx in scored_starts:
        if len(clips_to_submit) >= target_clips:
            break
        s_time = round(segments[s_idx].get("start", 0.0), 2)
        if is_overlapping(s_time, s_time + min_secs, used_ranges):
            continue

        title_label = f"{base_title} - Part {len(clips_to_submit) + 1}" if target_clips > 1 else base_title
        clip = extract_window(s_idx, title_label, "💡" if is_problem_solution else "🔥")
        if clip:
            if not is_overlapping(clip["start"], clip["end"], used_ranges):
                clips_to_submit.append(clip)
                used_ranges.append((clip["start"], clip["end"]))

    # 2. If len(clips_to_submit) < target_clips, search subsequent non-overlapping segments throughout the video
    if len(clips_to_submit) < target_clips:
        for idx, seg in enumerate(segments):
            if len(clips_to_submit) >= target_clips:
                break
            s_time = round(seg.get("start", 0.0), 2)
            if video_end_time - s_time < min_secs * 0.5:
                continue
            if is_overlapping(s_time, s_time + min_secs, used_ranges):
                continue

            seg_text = (seg.get("text") or "").strip()
            if len(seg_text.split()) < 4 and idx + 1 < len(segments):
                continue

            title_label = f"{base_title} - Part {len(clips_to_submit) + 1}" if target_clips > 1 else base_title
            clip = extract_window(idx, title_label, "💡" if is_problem_solution else "🔥")
            if clip:
                if not is_overlapping(clip["start"], clip["end"], used_ranges):
                    clips_to_submit.append(clip)
                    used_ranges.append((clip["start"], clip["end"]))

    # 3. Final relaxation if still under target_clips
    if len(clips_to_submit) < target_clips:
        for idx, seg in enumerate(segments):
            if len(clips_to_submit) >= target_clips:
                break
            s_time = round(seg.get("start", 0.0), 2)
            if is_overlapping(s_time, s_time + min_secs, used_ranges):
                continue

            title_label = f"{base_title} - Part {len(clips_to_submit) + 1}" if target_clips > 1 else base_title
            clip = extract_window(idx, title_label, "💡" if is_problem_solution else "🔥")
            if clip:
                if not is_overlapping(clip["start"], clip["end"], used_ranges):
                    clips_to_submit.append(clip)
                    used_ranges.append((clip["start"], clip["end"]))

    # 4. Ultimate fallback if no clip was found at all
    if not clips_to_submit:
        title_label = f"{base_title} - Part 1" if target_clips > 1 else base_title
        clip_fallback = extract_window(0, title_label, "💡" if is_problem_solution else "🔥")
        if clip_fallback:
            clips_to_submit.append(clip_fallback)

    # Strictly enforce user target_clips count
    clips_to_submit = clips_to_submit[:target_clips]

    # Ensure dynamic numbering if target_clips > 1
    if target_clips > 1:
        for i, c in enumerate(clips_to_submit):
            if " - Part " not in c.get("title", ""):
                c["title"] = f"{c.get('title', base_title)} - Part {i + 1}"

    try:
        try:
            from . import agent_hook
        except (ImportError, ValueError):
            import hooks.agent_hook as agent_hook
        agent_hook.submit_agent_clips(output_dir, clips_to_submit, source=source)
        print(f"✨ [AUTO-CURATOR] Successfully injected {len(clips_to_submit)} studio-aligned clip(s) for {os.path.basename(output_dir)} (Target: {target_clips}, Duration: {min_secs}-{max_secs}s)", flush=True)
    except Exception as e:
        print(f"⚠️ [AUTO-CURATOR] Injection error: {e}", flush=True)


def handle_transcript_hook(output_dir: str, hook_data: dict):
    """Wait for Antigravity Agent to review and curate clips.
    If Antigravity Agent is inactive after grace period, fallback safely to Groq."""
    try:
        from . import agent_hook
    except (ImportError, ValueError):
        import hooks.agent_hook as agent_hook

    grace_period = int(os.environ.get("AGENT_TIMEOUT_SECONDS", "60"))
    ov_path = os.path.join(output_dir, "agent_clips_override.json")
    
    print(f"⏳ [WATCHER] Waiting up to {grace_period}s for Antigravity Agent to claim review or submit clips...", flush=True)
    start_wait = time.time()
    last_ping = start_wait

    while time.time() - start_wait < grace_period:
        # 1. Did Agent already submit clips?
        if os.path.exists(ov_path):
            try:
                with open(ov_path, "r", encoding="utf-8") as f:
                    ov = json.load(f)
                if ov.get("source") == "local_agent_antigravity":
                    print(f"🎯 [WATCHER] Antigravity Agent submitted {len(ov.get('shorts', []))} clip(s). Groq fallback cancelled!", flush=True)
                    return
                elif len(ov.get("shorts", [])) > 0:
                    print(f"🎯 [WATCHER] Active override detected ({len(ov.get('shorts', []))} clips). Fallback cancelled.", flush=True)
                    return
            except Exception:
                pass

        # 2. Did Agent claim lock (actively reviewing)?
        if agent_hook.is_agent_review_active(output_dir):
            print(f"🔒 [WATCHER] Antigravity Agent review lock active! Holding off Groq fallback...", flush=True)
            lock_wait_start = time.time()
            while time.time() - lock_wait_start < 180:
                if os.path.exists(ov_path):
                    print(f"🎯 [WATCHER] Antigravity Agent completed curation while holding lock!", flush=True)
                    return
                if not agent_hook.is_agent_review_active(output_dir):
                    time.sleep(1.0)
                    if os.path.exists(ov_path):
                        print(f"🎯 [WATCHER] Antigravity Agent submitted clips after releasing lock!", flush=True)
                        return
                    break
                time.sleep(1.0)
            break

        time.sleep(1.0)
        if time.time() - last_ping >= 10:
            rem = max(0, int(grace_period - (time.time() - start_wait)))
            print(f"⏳ [WATCHER] Still waiting for Antigravity Agent... ({rem}s remaining before Groq fallback)", flush=True)
            last_ping = time.time()

    # Re-check before triggering fallback: did agent override appear?
    if os.path.exists(ov_path):
        return

    # Antigravity Agent did not respond / claim -> Trigger Groq fallback
    print(f"⏰ [WATCHER] Antigravity Agent inactive (no response in {grace_period}s).", flush=True)
    print(f"🤖 [WATCHER] Triggering Groq auto-curation fallback...", flush=True)
    auto_curate_hypit_clip(output_dir, source="watcher_groq_fallback")


HEARTBEAT_PID_FILE = ".agent_heartbeat.pid"
_HEARTBEAT_IGNORED_FILES = frozenset({
    "agent_review.lock",
    ".agent_review.lock",
    HEARTBEAT_PID_FILE,
    ".colab_origin.json",
    "agent_transcript_ready.json",
})


def _default_antigravity_brain_dir() -> str:
    env_dir = (os.environ.get("ANTIGRAVITY_BRAIN_DIR") or "").strip()
    if env_dir:
        return os.path.expanduser(env_dir)
    return os.path.join(os.path.expanduser("~"), ".gemini", "antigravity", "brain")


def _freshest_antigravity_transcript_mtime(brain_dir: str) -> Optional[float]:
    if not brain_dir or not os.path.isdir(brain_dir):
        return None
    freshest: Optional[float] = None
    try:
        with os.scandir(brain_dir) as entries:
            for entry in entries:
                if not entry.is_dir():
                    continue
                logs_dir = os.path.join(entry.path, ".system_generated", "logs")
                for fname in ("transcript.jsonl", "transcript_full.jsonl"):
                    fpath = os.path.join(logs_dir, fname)
                    try:
                        mtime = os.path.getmtime(fpath)
                    except OSError:
                        continue
                    if freshest is None or mtime > freshest:
                        freshest = mtime
    except OSError:
        return None
    return freshest


def is_antigravity_agent_active(
    output_dir: str,
    max_idle_sec: float = 150.0,
    brain_dir: Optional[str] = None,
    now: Optional[float] = None,
) -> bool:
    """Detect real Antigravity liveness from conversation transcript mtime or job workspace edits.

    Explicitly excludes lock/pid files written by the heartbeat itself so a stale
    heartbeat cannot keep itself alive indefinitely.
    """
    current = time.time() if now is None else float(now)
    resolved_brain = _default_antigravity_brain_dir() if brain_dir is None else brain_dir

    transcript_mtime = _freshest_antigravity_transcript_mtime(resolved_brain)
    if transcript_mtime is not None and (current - transcript_mtime) <= max_idle_sec:
        return True

    if output_dir and os.path.isdir(output_dir):
        try:
            with os.scandir(output_dir) as entries:
                for entry in entries:
                    if (
                        entry.name in _HEARTBEAT_IGNORED_FILES
                        or entry.name.startswith("agent_review.lock.tmp.")
                        or entry.name.startswith(".agent_review.lock.tmp.")
                    ):
                        continue
                    try:
                        mtime = entry.stat().st_mtime
                    except OSError:
                        continue
                    if (current - mtime) <= max_idle_sec:
                        return True
        except OSError:
            pass

    return False


def _has_local_override(output_dir: str) -> bool:
    ov_path = os.path.join(output_dir, "agent_clips_override.json")
    if not os.path.isfile(ov_path):
        return False
    try:
        with open(ov_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return bool(data and isinstance(data.get("shorts"), list) and len(data["shorts"]) > 0)
    except (OSError, json.JSONDecodeError):
        return False


def run_heartbeat_loop(
    output_dir: str,
    interval_sec: float = 45.0,
    lease_ttl_sec: float = 180.0,
    max_idle_sec: float = 150.0,
    max_total_sec: float = 3600.0,
    brain_dir: Optional[str] = None,
    poll_step_sec: float = 2.0,
) -> str:
    """Keep the review lock alive while Antigravity is genuinely working on ``output_dir``."""
    try:
        from . import agent_hook
    except (ImportError, ValueError):
        import hooks.agent_hook as agent_hook

    pid_path = os.path.join(output_dir, HEARTBEAT_PID_FILE)
    try:
        os.makedirs(output_dir, exist_ok=True)
        with open(pid_path, "w", encoding="utf-8") as pf:
            pf.write(str(os.getpid()))
    except OSError:
        pass

    lock_path = os.path.join(output_dir, agent_hook.AGENT_LOCK_FILE)
    started_at = time.time()
    last_renew = started_at
    reason = "stopped"

    try:
        while True:
            now = time.time()
            if _has_local_override(output_dir):
                reason = "local_override_exists"
                break
            if not os.path.isfile(lock_path):
                reason = "lock_released"
                break
            if (now - started_at) >= max_total_sec:
                reason = "max_total_reached"
                break

            if (now - last_renew) >= interval_sec:
                if not is_antigravity_agent_active(
                    output_dir, max_idle_sec=max_idle_sec, brain_dir=brain_dir, now=now
                ):
                    reason = "agent_idle"
                    break
                try:
                    res = agent_hook.renew_agent_review(
                        output_dir, claimed_by="antigravity", ttl_seconds=lease_ttl_sec
                    )
                    if not res.get("alive", False):
                        reason = str(res.get("reason") or "remote_stopped")
                        break
                except Exception:
                    # Transient tunnel hiccup: keep trying until lease or max_idle expires.
                    pass
                last_renew = time.time()

            time.sleep(min(poll_step_sec, max(0.05, interval_sec)))
    finally:
        try:
            if os.path.isfile(pid_path):
                with open(pid_path, "r", encoding="utf-8") as pf:
                    recorded = pf.read().strip()
                if recorded == str(os.getpid()):
                    os.remove(pid_path)
        except OSError:
            pass

    return reason


def _spawn_heartbeat_process(out_dir: str) -> None:
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return
    if os.environ.get("AGENT_HEARTBEAT_ENABLED", "1").strip().lower() in ("0", "false", "off", "no"):
        return
    try:
        cmd = [sys.executable, os.path.abspath(__file__), "--heartbeat", os.path.abspath(out_dir)]
        kwargs = {
            "stdin": subprocess.DEVNULL,
            "stdout": subprocess.DEVNULL,
            "stderr": subprocess.DEVNULL,
            "close_fds": True,
        }
        if os.name == "nt":
            creationflags = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NO_WINDOW", 0)
            kwargs["creationflags"] = creationflags
        else:
            kwargs["start_new_session"] = True
        subprocess.Popen(cmd, **kwargs)
    except Exception as exc:
        print(f"⚠️ [WATCHER] Failed to start smart heartbeat daemon: {exc}", flush=True)


def notify_agent(out_dir: str) -> None:
    """Claim the review lock for Antigravity and start a smart activity heartbeat,
    then let the watcher process exit so task completion wakes the chat agent."""
    try:
        from . import agent_hook
    except (ImportError, ValueError):
        import hooks.agent_hook as agent_hook

    ttl = float(os.environ.get("AGENT_REVIEW_TTL", "300"))
    agent_hook.claim_agent_review(out_dir, claimed_by="antigravity", ttl_seconds=ttl)
    _spawn_heartbeat_process(out_dir)
    print(
        f"🤖 [WATCHER] Handing off to Antigravity Agent (lease {int(ttl)}s + smart heartbeat auto-extend). "
        "Groq fallback runs only if Antigravity becomes idle.",
        flush=True,
    )


def _parse_mode_arg(argv) -> str:
    default_mode = (os.environ.get("AGENT_HOOK_MODE") or "auto").strip().lower()
    for i, arg in enumerate(argv):
        if arg.startswith("--mode="):
            val = arg.split("=", 1)[1].strip().lower()
            if val in ("auto", "local", "remote"):
                return val
        elif arg == "--mode" and i + 1 < len(argv):
            val = argv[i + 1].strip().lower()
            if val in ("auto", "local", "remote"):
                return val
    return default_mode if default_mode in ("auto", "local", "remote") else "auto"


def _mirror_remote_keyframes(tr_data: dict, local_job_dir: str, remote_url: str, token: str) -> list:
    """Download speaker keyframes from a remote Colab job, fail-open."""
    frames = tr_data.get("speaker_keyframes")
    if not isinstance(frames, list) or not frames:
        return []
    job_id = str(tr_data.get("job_id") or "").strip()
    if not job_id:
        return []
    downloaded = []
    base = str(remote_url or "").rstrip("/")
    try:
        import httpx
        headers = {"X-Agent-Hook-Token": token} if token else {}
    except Exception:
        return []
    for rel in frames:
        try:
            name = os.path.basename(str(rel or ""))
            if not name or not name.lower().endswith((".jpg", ".jpeg")):
                continue
            url = f"{base}/api/agent-hook/keyframe/{job_id}/{name}"
            resp = httpx.get(url, headers=headers, timeout=10.0, follow_redirects=True)
            if resp.status_code != 200 or not resp.content:
                continue
            kf_dir = os.path.join(local_job_dir, "keyframes")
            os.makedirs(kf_dir, exist_ok=True)
            with open(os.path.join(kf_dir, name), "wb") as handle:
                handle.write(resp.content)
            downloaded.append(f"keyframes/{name}")
        except Exception:
            continue
    return downloaded


def _context_summary_lines(tr_data: dict, local_job_dir: str) -> list:
    """Print context enrichment summary for the watcher banner."""
    if not isinstance(tr_data, dict):
        return []
    lines = []
    settings = tr_data.get("job_settings") if isinstance(tr_data.get("job_settings"), dict) else {}
    language = tr_data.get("detected_language") or tr_data.get("language") or "id"
    focus = tr_data.get("curation_focus") or tr_data.get("topic_focus") or "-"
    preset = settings.get("caption_preset") or os.environ.get("CAPTION_PRESET", "kinetic")
    three_on = settings.get("threejs_enabled")
    if three_on is None:
        three_on = os.environ.get("MOTION_ENABLE_THREEJS", "").strip().lower() in ("1", "true", "yes")
    lines.append(
        f"   Language      : {language} | Focus: {focus} | Preset: {preset} | 3D: {'on' if three_on else 'off'}"
    )
    hypit = tr_data.get("hypit_blueprint")
    if isinstance(hypit, dict) and hypit:
        archetype = hypit.get("archetype") or hypit.get("template_id") or "custom"
        lines.append(f"   Hypit Clone   : ACTIVE ({archetype})")
    keyframes = tr_data.get("speaker_keyframes")
    if isinstance(keyframes, list) and keyframes:
        lines.append(
            f"   Keyframes     : {os.path.join(local_job_dir, 'keyframes')}/ "
            f"({len(keyframes)} frames: read lighting/color mood + speaker face position only; "
            "do NOT clone speaker face into story persona)"
        )
    chapters = tr_data.get("chapter_outline")
    if not isinstance(chapters, list) or not chapters:
        meta = tr_data.get("video_meta") if isinstance(tr_data.get("video_meta"), dict) else {}
        chapters = meta.get("chapters") if isinstance(meta.get("chapters"), list) else []
    if chapters:
        lines.append(f"   Chapters      : {len(chapters)} chapter(s) available in transcript JSON")
    return lines


def _mirror_remote_transcript(
    remote_data: dict,
    remote_url: str,
    token: str,
    base_output_dir: str = "",
):
    """Mirror a remote Colab transcript to local output/<job_id>/ with .colab_origin.json."""
    try:
        from . import agent_hook
    except (ImportError, ValueError):
        import hooks.agent_hook as agent_hook

    raw_job_id = str(remote_data.get("job_id") or "").strip()
    safe_job_id = os.path.basename(raw_job_id)
    if not safe_job_id or safe_job_id in (".", ".."):
        safe_job_id = f"colab_job_{int(time.time())}"

    root_out = base_output_dir or os.path.join(backend_dir, "output")
    local_job_dir = os.path.abspath(os.path.join(root_out, safe_job_id))
    os.makedirs(local_job_dir, exist_ok=True)

    tr_data = dict(remote_data.get("transcript_data") or {})
    if not tr_data:
        tr_data = {
            "job_id": safe_job_id,
            "video_title": remote_data.get("video_title", "Colab Source Video"),
            "target_clips": remote_data.get("target_clips", 3),
            "min_seconds": remote_data.get("min_seconds", 60.0),
            "max_seconds": remote_data.get("max_seconds", 90.0),
            "topic_focus": remote_data.get("topic_focus", ""),
            "curation_focus": remote_data.get("curation_focus", ""),
            "language": remote_data.get("language", "id"),
            "timestamp": remote_data.get("timestamp", time.time()),
            "segments": [],
        }

    local_tr_path = os.path.join(local_job_dir, "agent_transcript_ready.json")
    local_ov_path = os.path.join(local_job_dir, "agent_clips_override.json")
    tr_data["job_id"] = safe_job_id
    tr_data["output_dir"] = local_job_dir
    tr_data["transcript_file"] = local_tr_path
    tr_data["override_file"] = local_ov_path
    tr_data["remote_url"] = remote_url
    tr_data["mode"] = "remote"

    downloaded_frames = _mirror_remote_keyframes(tr_data, local_job_dir, remote_url, token)
    if isinstance(tr_data.get("speaker_keyframes"), list):
        tr_data["speaker_keyframes"] = downloaded_frames

    with open(local_tr_path, "w", encoding="utf-8") as f:
        json.dump(tr_data, f, indent=2, ensure_ascii=False)

    agent_hook.write_colab_origin(local_job_dir, remote_url, token, safe_job_id)
    return local_job_dir, local_tr_path, local_ov_path


def poll_remote_hook_once(
    target: dict,
    seen_remote_jobs: set,
    agent_mode: bool = False,
    base_output_dir: str = "",
) -> dict:
    """Poll Colab /api/agent-hook/latest once; mirrors new transcripts locally."""
    try:
        from . import agent_hook
    except (ImportError, ValueError):
        import hooks.agent_hook as agent_hook

    remote_url = target["url"]
    token = target.get("token", "")
    data = agent_hook._remote_request(
        "GET",
        f"{remote_url}/api/agent-hook/latest",
        token=token,
        timeout=10.0,
        max_attempts=1,
    )
    job_id = str(data.get("job_id") or "").strip()
    ts = float(data.get("timestamp") or 0.0)
    if not job_id:
        return {"handled": False}

    key = (job_id, round(ts, 2))
    if key in seen_remote_jobs:
        return {"handled": False}

    if data.get("override_exists"):
        seen_remote_jobs.add(key)
        return {"handled": False}

    local_job_dir, local_tr_path, local_ov_path = _mirror_remote_transcript(
        data, remote_url, token, base_output_dir=base_output_dir
    )
    seen_remote_jobs.add(key)

    print("\n" + "=" * 70, flush=True)
    print("📡 [WATCHER -> ANTIGRAVITY AGENT] New COLAB transcript ready for review!", flush=True)
    print(f"   Mode          : COLAB MODE 2 ({remote_url})", flush=True)
    print(f"   Job ID        : {job_id}", flush=True)
    print(f"   Local Mirror  : {local_tr_path}", flush=True)
    print(f"   Override File : {local_ov_path} (auto-POSTs to Colab)", flush=True)
    print(
        f"   Target Clips  : {data.get('target_clips', 3)} | "
        f"Duration: {data.get('min_seconds', 60)}-{data.get('max_seconds', 90)}s",
        flush=True,
    )
    mirrored_tr = {}
    try:
        with open(local_tr_path, "r", encoding="utf-8") as trf:
            mirrored_tr = json.load(trf)
    except Exception:
        mirrored_tr = data.get("transcript_data") if isinstance(data.get("transcript_data"), dict) else {}
    for line in _context_summary_lines(mirrored_tr, local_job_dir):
        print(line, flush=True)
    _print_illustration_skill_brief(is_explainer=False)
    print("=" * 70 + "\n", flush=True)

    if agent_mode:
        notify_agent(local_job_dir)
    else:
        print(
            "💡 [WATCHER] Colab holds its own Groq fallback timer. "
            "Curate & call agent_hook.submit_agent_clips(local_job_dir, clips) to push to Colab.",
            flush=True,
        )

    return {
        "handled": True,
        "job_id": job_id,
        "local_job_dir": local_job_dir,
        "local_transcript": local_tr_path,
    }


def main():
    if "--heartbeat" in sys.argv:
        idx = sys.argv.index("--heartbeat")
        if idx + 1 >= len(sys.argv):
            sys.exit(2)
        target_dir = sys.argv[idx + 1]
        interval = float(os.environ.get("AGENT_HEARTBEAT_INTERVAL", "45"))
        lease = float(os.environ.get("AGENT_HEARTBEAT_LEASE", "180"))
        max_idle = float(os.environ.get("AGENT_HEARTBEAT_MAX_IDLE", "150"))
        max_total = float(os.environ.get("AGENT_HEARTBEAT_MAX_SECONDS", "3600"))
        run_heartbeat_loop(
            target_dir,
            interval_sec=interval,
            lease_ttl_sec=lease,
            max_idle_sec=max_idle,
            max_total_sec=max_total,
        )
        sys.exit(0)

    try:
        from . import agent_hook
    except (ImportError, ValueError):
        import hooks.agent_hook as agent_hook

    continuous = "--continuous" in sys.argv or "--continous" in sys.argv or "-c" in sys.argv
    agent_mode = "--agent" in sys.argv
    requested_mode = _parse_mode_arg(sys.argv[1:])
    start_time = time.time()
    watch_start_ts = start_time
    last_seen_ts = start_time - 1.0
    seen_remote_jobs = set()
    seen_explainer_keys = set()
    timeout = 1200
    start_loop = time.time()

    last_active_mode = None
    last_err_log = 0.0
    remote_backoff = 2.0

    mode_str = "AGENT ONE-SHOT" if agent_mode else ("CONTINUOUS" if continuous else "ONE-SHOT")
    print(
        f"[WATCHER] Watching for transcript hooks ({mode_str}, target={requested_mode}) "
        f"updated after {start_time:.2f}...",
        flush=True,
    )

    while continuous or agent_mode or (time.time() - start_loop < timeout):
        target = agent_hook.resolve_hook_target(mode=requested_mode)
        active_key = (target["mode"], target.get("url"), target.get("healthy"))
        if active_key != last_active_mode:
            if target["mode"] == "remote" and target.get("url"):
                print(f"🔄 [WATCHER] Active mode: COLAB MODE 2 ({target['url']})", flush=True)
            elif target.get("reason") == "colab_unreachable_fallback_local":
                print(
                    f"🔄 [WATCHER] Colab ({target.get('url')}) unreachable -> auto-switched to LOCAL MODE",
                    flush=True,
                )
            elif target.get("reason") == "remote_unconfigured":
                print("⚠️ [WATCHER] --mode remote requested but no Colab session found.", flush=True)
            else:
                print("🔄 [WATCHER] Active mode: LOCAL (filesystem)", flush=True)
            last_active_mode = active_key

        if target["mode"] == "remote" and target.get("url"):
            try:
                if agent_mode:
                    exp = get_latest_explainer_hook_info(target)
                    if exp and should_handle_explainer_hook(exp, watch_start_ts):
                        key = (str(exp.get("job_id")), round(float(exp.get("timestamp") or 0.0), 2))
                        if key not in seen_explainer_keys:
                            seen_explainer_keys.add(key)
                            handle_explainer_hook(exp, remote_target=target)
                            sys.exit(0)
                res = poll_remote_hook_once(
                    target,
                    seen_remote_jobs=seen_remote_jobs,
                    agent_mode=agent_mode,
                )
                remote_backoff = 2.0
                if res.get("handled") and (agent_mode or not continuous):
                    sys.exit(0)
                time.sleep(2.0)
            except FileNotFoundError:
                remote_backoff = 2.0
                time.sleep(2.0)
            except PermissionError as exc:
                now = time.time()
                if now - last_err_log >= 30.0:
                    print(f"🔐 [WATCHER] {exc}", flush=True)
                    last_err_log = now
                time.sleep(5.0)
            except Exception as exc:
                now = time.time()
                if now - last_err_log >= 15.0:
                    print(f"⚠️ [WATCHER] Remote poll error ({exc}); retrying in {int(remote_backoff)}s", flush=True)
                    last_err_log = now
                # Invalidate health cache so auto-mode can switch back to local if tunnel died
                agent_hook._HEALTH_CACHE.pop(target["url"], None)
                time.sleep(remote_backoff)
                remote_backoff = min(remote_backoff * 2.0, 15.0)
            continue

        # Local filesystem watcher path
        if agent_mode:
            try:
                exp = get_latest_explainer_hook_info(None)
                if exp and should_handle_explainer_hook(exp, watch_start_ts):
                    key = (str(exp.get("job_id")), round(float(exp.get("timestamp") or 0.0), 2))
                    if key not in seen_explainer_keys:
                        seen_explainer_keys.add(key)
                        handle_explainer_hook(exp)
                        sys.exit(0)
            except Exception:
                pass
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
                            out_dir = data.get("output_dir")
                            job_id = data.get("job_id") or os.path.basename(out_dir or "")
                            tr_file = data.get("transcript_file", "")
                            ov_file = data.get("override_file", "")

                            print("\n" + "=" * 70, flush=True)
                            print("📡 [WATCHER -> ANTIGRAVITY AGENT] New transcript ready for review!", flush=True)
                            print(f"   Job ID        : {job_id}", flush=True)
                            print(f"   Transcript    : {tr_file}", flush=True)
                            print(f"   Override File : {ov_file}", flush=True)
                            print(
                                f"   Target Clips  : {data.get('target_clips', 3)} | "
                                f"Duration: {data.get('min_seconds', 60)}-{data.get('max_seconds', 90)}s",
                                flush=True,
                            )
                            local_tr_data = {}
                            if tr_file and os.path.exists(tr_file):
                                try:
                                    with open(tr_file, "r", encoding="utf-8") as trf:
                                        local_tr_data = json.load(trf)
                                except Exception:
                                    local_tr_data = {}
                            if not local_tr_data:
                                local_tr_data = data
                            local_job_dir = out_dir or os.path.dirname(tr_file or "")
                            for line in _context_summary_lines(local_tr_data, local_job_dir):
                                print(line, flush=True)
                            _print_illustration_skill_brief(is_explainer=False)
                            print("=" * 70 + "\n", flush=True)

                            if agent_mode:
                                if out_dir and os.path.exists(out_dir):
                                    notify_agent(out_dir)
                                    sys.exit(0)
                                continue
                            if out_dir and os.path.exists(out_dir):
                                handle_transcript_hook(out_dir, data)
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

