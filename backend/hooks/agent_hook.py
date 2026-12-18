"""
Agent Hook & Intercept Module for ShortsCraft.
Supports both local filesystem curation and remote Colab HTTPS bridge with auto-switch.
"""

import html as html_lib
import json
import math
import os
import re
import subprocess
import sys
import time
from typing import Any, Dict, List, Optional, Tuple

backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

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

_REPO_ROOT = os.path.abspath(os.path.join(backend_dir, ".."))
LATEST_HOOK_FILE = os.path.join("output", "latest_agent_hook.json")
AGENT_LOCK_FILE = "agent_review.lock"
COLAB_ORIGIN_FILE = ".colab_origin.json"
COLAB_SESSION_FILE = os.path.join(_REPO_ROOT, ".cache", "colab_session.json")

_HEALTH_CACHE: Dict[str, Tuple[float, bool]] = {}
_HEALTH_CACHE_TTL = 8.0

MOTION_TEMPLATES = (
    "stat_compare",
    "checklist_steps",
    "kinetic_punch",
    "quote_callout",
    "article_highlight",
    "terminal_insert",
    "timeline_progress",
    "cause_effect",
    "mini_callout",
    "speaker_strap",
    "custom_html",
    "big_number",
    "donut_progress",
    "bar_compare",
    "icon_grid",
    "reaction_burst",
    "lower_third",
)
MOTION_MODES = ("cutaway", "overlay_card", "behind_head")
MOTION_MODE_MIN_START = {"cutaway": 3.5, "overlay_card": 1.5, "behind_head": 0.5}
# Editorial surfaces: one flat accent per surface, never a light source.
MOTION_THEMES = ("warm_light", "clean_dark", "light_grid", "dark_grid")
MOTION_DEFAULT_THEME = "clean_dark"
MOTION_STYLES = ("ink_motion", "clay_motion", "origami", "three_3d")
MOTION_STYLE_DEFAULT_SFX = {
    "clay_motion": "clay_pop",
    "ink_motion": "ink_scratch",
    "origami": "paper_fold",
    "three_3d": "whoosh",
}

# How a cue moves in and out, and how hard it lands.
MOTION_PERSONALITIES = ("calm", "firm", "energetic")
MOTION_DEFAULT_PERSONALITY = "firm"
ENTRANCE_VARIANTS = ("rise", "slide_left", "slide_right", "scale_pop", "mask_wipe")
MOTION_EXITS = ("pull_back", "fade", "slide_out")
MOTION_DEFAULT_EXIT = "pull_back"

# Flat icon ids the renderer ships, so an unknown icon is simply ignored.
MOTION_ICON_IDS = (
    "money",
    "chart_up",
    "chart_down",
    "warning",
    "check",
    "cross",
    "brain",
    "clock",
    "person",
    "people",
    "target",
    "bulb",
    "lock",
    "rocket",
    "fire",
    "heart",
    "question",
    "star",
    "arrow_right",
    "calendar",
    "book",
    "bank",
    "phone",
    "globe",
)
# Emoji character to icon id, matched after the variation selectors are stripped.
MOTION_ICON_EMOJI_ALIASES = {
    "\U0001F4B0": "money",
    "\U0001F4C8": "chart_up",
    "\U0001F4C9": "chart_down",
    "\u26A0": "warning",
    "\u2714": "check",
    "\u274C": "cross",
    "\U0001F9E0": "brain",
    "\u23F0": "clock",
    "\U0001F464": "person",
    "\U0001F465": "people",
    "\U0001F3AF": "target",
    "\U0001F4A1": "bulb",
    "\U0001F512": "lock",
    "\U0001F680": "rocket",
    "\U0001F525": "fire",
    "\u2665": "heart",
    "\u2753": "question",
    "\u2B50": "star",
    "\u27A1": "arrow_right",
    "\U0001F4C5": "calendar",
    "\U0001F4D6": "book",
    "\U0001F3E6": "bank",
    "\U0001F4DE": "phone",
    "\U0001F310": "globe",
    # Characters that have no emoji presentation of their own.
    "\u2705": "check",
    "\u2713": "check",
    "\u26A1": "rocket",
    "\u279C": "arrow_right",
    "\u2192": "arrow_right",
    "\u2764": "heart",
    "\U0001F552": "clock",
    "\U0001F4F1": "phone",
    "\U0001F4DA": "book",
    "\U0001F4D5": "book",
}

# A custom cue carries its own document, so its fields get a bigger budget.
MOTION_CUSTOM_HTML_MAX = {"html": 32 * 1024, "css": 12 * 1024, "js": 12 * 1024}
# Nothing that reaches the network, spawns a script, or breaks the seek.
MOTION_CUSTOM_HTML_FORBIDDEN = (
    "<script",
    "<iframe",
    "<object",
    "<embed",
    "<link",
    "fetch(",
    "xmlhttprequest",
    "websocket",
    "eventsource",
    "sendbeacon",
    "import(",
    "eval(",
    "new function",
    "document.write",
    "document.cookie",
    "localstorage",
    "sessionstorage",
    "indexeddb",
    "postmessage",
    "window.open(",
    "location.href",
    "location.assign",
    "location.replace",
    "settimeout(",
    "setinterval(",
    "requestanimationframe",
    "math.random",
    "date.now",
    "performance.now",
)
MOTION_CUE_MIN_DURATION = 2.5
MOTION_CUE_MAX_DURATION = 5.5
MOTION_CUE_STORY_MAX_DURATION = 18.0
MOTION_BEAT_MAX_COUNT = 12
MOTION_BEAT_MAX_GAP = 3.0
MOTION_BEAT_AUTOFILL_GAP = 2.6
MOTION_BEAT_AUTOFILL_MAX = 2
MOTION_CUE_MIN_START = 3.5
MOTION_CUE_MIN_GAP = 3.0
MOTION_CUE_MIN_GAP_OVERLAY = 1.5
MOTION_CUE_TAIL_GUARD = 1.5
# The card settles just before the keyword is spoken, so the graphic is ready
# on the beat instead of chasing it.
MOTION_CUE_LEAD_IN = 0.20
MOTION_CUE_LEAD_IN_MAX = 1.0


def illustration_only_enabled() -> bool:
    """Only illustrated custom_html cues render while this flag is on."""
    return os.environ.get("MOTION_ILLUSTRATION_ONLY", "").strip().lower() in ("1", "true", "yes")


def threejs_enabled() -> bool:
    """Offline deterministic Three.js style is opt-in."""
    return os.environ.get("MOTION_ENABLE_THREEJS", "").strip().lower() in ("1", "true", "yes")


def behind_head_enabled() -> bool:
    return os.environ.get("MOTION_ENABLE_BEHIND_HEAD", "").strip().lower() in ("1", "true", "yes")


def spatial_overlay_enabled() -> bool:
    raw = os.environ.get("MOTION_ENABLE_SPATIAL_OVERLAY", "1").strip().lower()
    return raw not in ("0", "false", "no", "off")


def skip_cutaway_on_slide_enabled() -> bool:
    raw = os.environ.get("MOTION_SKIP_CUTAWAY_ON_SLIDE", "1").strip().lower()
    return raw not in ("0", "false", "no", "off")


def _motion_cue_cap(clip_duration: Optional[float]) -> Optional[int]:
    """How many cues a clip may carry.

    Unset (or 0) leaves the count to the timing guardrails, so a dense 90s
    clip can carry more than two cues. "auto" scales with clip length, a
    number caps it outright.
    """
    raw = os.environ.get("BANG_MOTION_MAX_CUES", "").strip().lower()
    if not raw or raw == "0":
        return None
    if raw == "auto":
        if not clip_duration or not math.isfinite(float(clip_duration)):
            return None
        return max(2, int((float(clip_duration) - 5.0) / 7.0))
    try:
        cap = int(raw)
    except ValueError:
        return None
    return cap if cap > 0 else None


def _cues_can_overlap(mode_a: str, mode_b: str) -> bool:
    """Combo mode: behind_head (Zone A) and spatial overlay_card (Zone B) occupy disjoint vertical bands."""
    return (mode_a == "behind_head" and mode_b == "overlay_card") or (
        mode_a == "overlay_card" and mode_b == "behind_head"
    )


def _motion_gap(mode_a: str, mode_b: str) -> float:
    """A full-screen cutaway needs the longer breath before the next cue."""
    return max(
        MOTION_CUE_MIN_GAP_OVERLAY if mode_a in ("overlay_card", "behind_head") else MOTION_CUE_MIN_GAP,
        MOTION_CUE_MIN_GAP_OVERLAY if mode_b in ("overlay_card", "behind_head") else MOTION_CUE_MIN_GAP,
    )


def _motion_start(raw: Any) -> float:
    try:
        value = float(raw)
    except (TypeError, ValueError):
        return 0.0
    return value if math.isfinite(value) else 0.0


_BEAT_ID_RE = re.compile(r"[^a-zA-Z0-9_-]+")


def _sanitize_motion_beats(raw_beats: Any) -> List[Dict[str, Any]]:
    """Validate optional progressive story beats attached to a cue."""
    if not isinstance(raw_beats, list):
        return []
    beats: List[Dict[str, Any]] = []
    seen_ids: set = set()
    for idx, item in enumerate(raw_beats):
        if len(beats) >= MOTION_BEAT_MAX_COUNT:
            break
        if not isinstance(item, dict):
            continue
        raw_id = _BEAT_ID_RE.sub("_", str(item.get("id") or f"beat_{idx + 1}").strip()).strip("_")[:32]
        beat_id = raw_id or f"beat_{idx + 1}"
        if beat_id in seen_ids:
            beat_id = f"{beat_id}_{idx + 1}"[:32]
        seen_ids.add(beat_id)

        beat: Dict[str, Any] = {"id": beat_id}
        anchor = str(item.get("anchor_phrase") or "").strip()[:80]
        if anchor:
            beat["anchor_phrase"] = anchor
        if item.get("offset_sec") is not None:
            try:
                off = float(item.get("offset_sec"))
                if math.isfinite(off) and off >= 0.0:
                    beat["offset_sec"] = round(min(MOTION_CUE_STORY_MAX_DURATION, off), 3)
            except (TypeError, ValueError):
                pass
        sfx_val = str(item.get("sfx") or "").strip()[:40]
        if sfx_val:
            beat["sfx"] = sfx_val
        kind_val = str(item.get("kind") or "").strip().lower()
        if kind_val in ("beat", "micro"):
            beat["kind"] = kind_val
        if anchor or "offset_sec" in beat:
            beats.append(beat)
    return beats


def _warn_beat_dead_air(cue_id: str, beats: List[Dict[str, Any]], duration: float) -> None:
    """Flag dead-air gaps > MOTION_BEAT_MAX_GAP between consecutive beats on story cues."""
    if duration <= MOTION_CUE_MAX_DURATION or len(beats) < 2:
        return
    timed = [b for b in beats if isinstance(b.get("offset_sec"), (int, float))]
    if len(timed) < 2:
        return
    timed.sort(key=lambda b: float(b["offset_sec"]))
    for idx in range(len(timed) - 1):
        gap = float(timed[idx + 1]["offset_sec"]) - float(timed[idx]["offset_sec"])
        if gap > MOTION_BEAT_MAX_GAP:
            print(
                f"⚠️ [motion-beats] {cue_id} has {gap:.2f}s visual hold between "
                f"'{timed[idx]['id']}' and '{timed[idx + 1]['id']}' (>{MOTION_BEAT_MAX_GAP}s); "
                "add a micro-beat or split cue to prevent dead air.",
                flush=True,
            )
            break


def _motion_lead_in(raw: Any) -> Optional[float]:
    """Per-cue lead in, so a card can settle right before its own keyword."""
    if raw is None:
        return None
    try:
        value = float(raw)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(value):
        return None
    return round(max(0.0, min(MOTION_CUE_LEAD_IN_MAX, value)), 3)


def _punch_words(data: Dict[str, Any]) -> List[str]:
    """The words a punch headline carries: an explicit list, or the headline."""
    raw = data.get("punch_words")
    if isinstance(raw, list):
        words = [str(item).strip() for item in raw if isinstance(item, str) and item.strip()]
        if words:
            return words
    return [word for word in str(data.get("headline") or "").split() if word]


def resolve_motion_icon(raw: Any) -> Optional[str]:
    """Canonical icon id for an icon id or an emoji character.

    An unknown value resolves to None, so the cue renders without an icon
    instead of losing the cue.
    """
    if not isinstance(raw, str):
        return None
    value = raw.strip().replace("\uFE0E", "").replace("\uFE0F", "").strip()
    if not value:
        return None
    lowered = value.lower()
    if lowered in MOTION_ICON_IDS:
        return lowered
    return MOTION_ICON_EMOJI_ALIASES.get(value)


def _motion_item(raw: Dict[str, Any]) -> Dict[str, Any]:
    """One item object: label, value and a resolved icon, nothing else."""
    item: Dict[str, Any] = {}
    label = raw.get("label")
    if isinstance(label, str):
        item["label"] = label[:60]
    value = raw.get("value")
    if isinstance(value, str):
        item["value"] = value[:40]
    elif isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value):
        item["value"] = value
    icon = raw.get("icon")
    if isinstance(icon, str):
        resolved = resolve_motion_icon(icon[:40])
        if resolved:
            item["icon"] = resolved
    return item


def _motion_items(raw: Any) -> List[Any]:
    """Up to six item entries, as plain strings or as clean objects."""
    items: List[Any] = []
    for entry in raw:
        if len(items) >= 6:
            break
        if isinstance(entry, str):
            items.append(entry[:140])
        elif isinstance(entry, dict):
            cleaned = _motion_item(entry)
            if cleaned:
                items.append(cleaned)
    return items


def _motion_data(raw: Any, template: str = "") -> Dict[str, Any]:
    """Keep only scalar cue fields, with text length bounds."""
    data: Dict[str, Any] = {}
    if not isinstance(raw, dict):
        return data
    custom = template == "custom_html"
    for key, value in raw.items():
        if isinstance(value, str):
            limit = MOTION_CUSTOM_HTML_MAX.get(key, 240) if custom else 240
            data[key] = value[:limit]
        elif isinstance(value, bool):
            data[key] = value
        elif isinstance(value, (int, float)) and math.isfinite(value):
            data[key] = value
        elif isinstance(value, list):
            if key == "items":
                data[key] = _motion_items(value)
            elif key != "icons":
                data[key] = [item[:140] for item in value if isinstance(item, str)][:6]

    for key in ("icon", "emoji"):
        resolved = resolve_motion_icon(data.get(key))
        if resolved:
            data[key] = resolved
        else:
            data.pop(key, None)

    icons: List[str] = []
    for entry in raw.get("icons") or []:
        if not isinstance(entry, str):
            continue
        resolved = resolve_motion_icon(entry[:40])
        if resolved:
            icons.append(resolved)
        if len(icons) >= 6:
            break
    if icons:
        data["icons"] = icons
    else:
        data.pop("icons", None)

    if template == "kinetic_punch":
        # The accent may only land on a word the headline actually carries.
        accent = str(data.get("accent_word") or "").strip().lower()
        if accent and accent not in {word.lower() for word in _punch_words(data)}:
            data.pop("accent_word", None)
    return data


_CUSTOM_HTML_FORBIDDEN_RE = re.compile(
    r"\b(?:window\s*\.\s*open|fetch|eval|settimeout|setinterval)\s*\(",
    re.IGNORECASE,
)


def _custom_html_is_safe(data: Dict[str, Any]) -> bool:
    """A custom cue may not reach the network or break the deterministic seek.

    The render service runs the same screen with stricter patterns, so a
    payload that slips past here is still refused before it is executed.
    """
    blob = " ".join(str(data.get(key, "")) for key in ("html", "css", "js")).lower()
    if any(pattern in blob for pattern in MOTION_CUSTOM_HTML_FORBIDDEN):
        return False
    return _CUSTOM_HTML_FORBIDDEN_RE.search(blob) is None


def _warn_mode_runs(cues: List[Dict[str, Any]]) -> None:
    """Warn about three cues in a row with the same mode."""
    run_mode: Optional[str] = None
    run_length = 0
    for cue in cues:
        if not isinstance(cue, dict):
            continue
        mode = str(cue.get("mode") or "")
        if mode == run_mode:
            run_length += 1
            continue
        _print_mode_run(run_mode, run_length)
        run_mode = mode
        run_length = 1
    _print_mode_run(run_mode, run_length)


def _print_mode_run(mode: Optional[str], length: int) -> None:
    if mode and length >= 3:
        print(
            f"[motion-diversify] {length} consecutive cues share mode '{mode}' (kept as is)",
            flush=True,
        )


def diversify_motion_cues(cues: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Give every cue an entrance and keep repeated templates apart.

    A cue that repeats the template of the cue before it keeps its place, but
    its entrance rotates to the next variant, so the movement never repeats
    itself. Three cues in a row with the same mode are left alone: moving a
    layout without knowing the clip is not our call, so it only gets a warning.
    """
    _warn_mode_runs(cues)

    diversified: List[Dict[str, Any]] = []
    previous_template: Optional[str] = None
    previous_entrance: Optional[str] = None
    for index, cue in enumerate(cues):
        if not isinstance(cue, dict):
            continue
        explicit = str(cue.get("entrance") or "").strip().lower()
        entrance = explicit if explicit in ENTRANCE_VARIANTS else ENTRANCE_VARIANTS[index % len(ENTRANCE_VARIANTS)]
        if index > 0 and cue.get("template") == previous_template and previous_entrance == entrance:
            entrance = ENTRANCE_VARIANTS[(ENTRANCE_VARIANTS.index(entrance) + 1) % len(ENTRANCE_VARIANTS)]
        diversified_cue = dict(cue)
        diversified_cue["entrance"] = entrance
        diversified.append(diversified_cue)
        previous_template = diversified_cue.get("template")
        previous_entrance = entrance
    return diversified


def sanitize_motion_cues(cues: Any, clip_duration: Optional[float] = None) -> List[Dict[str, Any]]:
    """Validate the motion cues an agent attached to a clip.

    Guardrails: safe durations, no collision with the auto-hook at the head of
    the clip, enough air between cues so the clip never turns into a
    slideshow, and a cue count the timing rules can actually carry. Invalid
    cues are dropped, never repaired.
    """
    if not isinstance(cues, list):
        return []

    cap = _motion_cue_cap(clip_duration)
    accepted: List[Dict[str, Any]] = []
    dropped: List[str] = []

    # Sorting first keeps the overlap check consistent no matter what order the
    # agent (or the anchor snap) produced the cues in.
    candidates = sorted(
        (cue for cue in cues if isinstance(cue, dict)),
        key=lambda cue: (_motion_start(cue.get("start_offset")), str(cue.get("id") or "")),
    )

    for raw in candidates:
        if cap is not None and len(accepted) >= cap:
            break
        if not isinstance(raw, dict):
            continue

        cue_id = str(raw.get("id") or f"cue_{len(accepted) + len(dropped) + 1}")
        template = str(raw.get("template") or "")
        if template not in MOTION_TEMPLATES:
            hint = ""
            if not template and raw.get("template_id"):
                hint = " (found template_id; use 'template')"
            dropped.append(f"{cue_id}:invalid_template{hint}")
            continue
        raw_mode_hint = str(raw.get("mode") or "cutaway").strip().lower()
        is_behind_head_hint = raw_mode_hint == "behind_head" and behind_head_enabled()
        if illustration_only_enabled() and template != "custom_html":
            if not (is_behind_head_hint and template in ("kinetic_punch", "big_number")):
                dropped.append(f"{cue_id}:illustration_only_non_custom")
                continue
        if (
            template == "custom_html"
            and str(raw.get("style") or "").strip().lower() == "three_3d"
            and not threejs_enabled()
        ):
            dropped.append(f"{cue_id}:threejs_disabled")
            continue

        mode = str(raw.get("mode") or "cutaway").strip().lower()
        if mode not in MOTION_MODES:
            mode = "cutaway"
        if template in ("speaker_strap", "lower_third"):
            # A name strap or a lower third is a panel over the video, never a
            # takeover. The renderer resolves the same rule, so both sides read
            # the same gap and drop the same cues.
            mode = "overlay_card"
        if mode == "behind_head" and not behind_head_enabled():
            mode = "overlay_card"
        if mode == "cutaway" and len(accepted) >= 2 and accepted[-1].get("mode") == "cutaway" and accepted[-2].get("mode") == "cutaway":
            # Pacing/adaptive budget: never three cutaways in a row.
            mode = "overlay_card"

        try:
            duration = float(raw.get("duration"))
            start = float(raw.get("start_offset"))
        except (TypeError, ValueError):
            dropped.append(f"{cue_id}:invalid_timing")
            continue
        if not math.isfinite(duration) or not math.isfinite(start):
            dropped.append(f"{cue_id}:invalid_timing")
            continue

        end_anchor = str(raw.get("end_anchor_phrase") or "").strip()[:80]
        beats = _sanitize_motion_beats(raw.get("beats"))
        is_story_cue = bool(end_anchor) or len(beats) >= 2
        max_duration = MOTION_CUE_STORY_MAX_DURATION if is_story_cue else MOTION_CUE_MAX_DURATION

        duration = min(max_duration, max(MOTION_CUE_MIN_DURATION, duration))
        mode_min_start = MOTION_MODE_MIN_START.get(mode, MOTION_CUE_MIN_START)
        start = max(mode_min_start, start)

        theme = str(raw.get("theme") or "").strip().lower()
        if theme not in MOTION_THEMES:
            theme = MOTION_DEFAULT_THEME

        data = _motion_data(raw.get("data"), template)
        if template == "custom_html" and not _custom_html_is_safe(data):
            # A hostile custom payload never reaches the job metadata.
            dropped.append(f"{cue_id}:unsafe_custom_html")
            continue

        if clip_duration and math.isfinite(clip_duration):
            latest = clip_duration - MOTION_CUE_TAIL_GUARD - duration
            if latest < mode_min_start:
                dropped.append(f"{cue_id}:exceeds_clip_tail")
                continue
            start = min(start, latest)

        overlaps = any(
            not _cues_can_overlap(mode, cue["mode"])
            and start < cue["start_offset"] + cue["duration"] + _motion_gap(mode, cue["mode"])
            and cue["start_offset"] < start + duration + _motion_gap(mode, cue["mode"])
            for cue in accepted
        )
        if overlaps:
            dropped.append(f"{cue_id}:overlap_gap")
            continue

        personality = str(raw.get("personality") or "").strip().lower()
        if personality not in MOTION_PERSONALITIES:
            personality = MOTION_DEFAULT_PERSONALITY
        exit_style = str(raw.get("exit") or "").strip().lower()
        if exit_style not in MOTION_EXITS:
            exit_style = MOTION_DEFAULT_EXIT
        entrance = str(raw.get("entrance") or "").strip().lower()
        if entrance not in ENTRANCE_VARIANTS:
            entrance = ""

        style = str(raw.get("style") or "").strip().lower()
        if style not in MOTION_STYLES:
            style = ""
        sfx = str(raw.get("sfx") or "").strip()[:40]
        if template == "custom_html" and not sfx:
            sfx = MOTION_STYLE_DEFAULT_SFX.get(style, "")

        spatial_raw = raw.get("spatial_anchor")
        spatial_anchor = None
        if isinstance(spatial_raw, str) and spatial_raw.strip().lower() in ("left", "right"):
            spatial_anchor = spatial_raw.strip().lower()
        elif isinstance(spatial_raw, dict):
            spatial_anchor = {}
            for key in ("x", "y", "width", "height", "top", "bottom"):
                try:
                    if spatial_raw.get(key) is not None:
                        spatial_anchor[key] = round(float(spatial_raw[key]), 2)
                except (TypeError, ValueError):
                    pass
            side_val = str(spatial_raw.get("side") or "").strip().lower()
            if side_val in ("left", "right"):
                spatial_anchor["side"] = side_val
        resolved_raw = raw.get("resolved_anchor") or raw.get("resolved_box")
        resolved_anchor = None
        if isinstance(resolved_raw, dict):
            resolved_anchor = {}
            for key in ("x", "y", "width", "height", "top", "bottom", "side", "zone"):
                if resolved_raw.get(key) is not None:
                    val = resolved_raw[key]
                    try:
                        resolved_anchor[key] = round(float(val), 2) if key not in ("side", "zone") else str(val)[:40]
                    except (TypeError, ValueError):
                        pass

        cue = {
            "id": str(raw.get("id") or f"cue_{len(accepted) + 1}"),
            "template": template,
            "mode": mode if mode in MOTION_MODES else "cutaway",
            "start_offset": round(start, 3),
            "duration": round(duration, 3),
            "theme": theme,
            "personality": personality,
            "exit": exit_style,
            "data": data,
        }
        if entrance:
            cue["entrance"] = entrance
        if style:
            cue["style"] = style
        if sfx:
            cue["sfx"] = sfx
        if spatial_anchor:
            cue["spatial_anchor"] = spatial_anchor
        if resolved_anchor:
            cue["resolved_anchor"] = resolved_anchor
        if raw.get("hide_bottom_caption") in (True, 1, "1", "true", "yes"):
            cue["hide_bottom_caption"] = True
        if raw.get("matte_path"):
            cue["matte_path"] = str(raw.get("matte_path"))[:500]
        anchor = str(raw.get("anchor_phrase") or "").strip()[:80]
        if anchor:
            cue["anchor_phrase"] = anchor
        if end_anchor:
            cue["end_anchor_phrase"] = end_anchor
        if beats:
            cue["beats"] = beats
            _warn_beat_dead_air(cue["id"], beats, duration)
        lead_in = _motion_lead_in(raw.get("lead_in"))
        if lead_in is not None:
            cue["lead_in"] = lead_in
        accepted.append(cue)

    if dropped:
        print(
            f"⚠️ [motion-sanitize] Dropped {len(dropped)}/{len(candidates)} cue(s): {', '.join(dropped[:5])}",
            flush=True,
        )

    # Style diversity guard: flag >2 consecutive custom_html cues with the same style.
    run_style, run_len = "", 0
    for cue in accepted:
        if cue.get("template") != "custom_html":
            run_style, run_len = "", 0
            continue
        style_name = str(cue.get("style") or "")
        if style_name and style_name == run_style:
            run_len += 1
        else:
            run_style, run_len = style_name, 1
        if run_len == 3:
            print(
                f"⚠️ [motion-sanitize] Style diversity: 3 consecutive custom_html cues use '{style_name}'; "
                "rotate ink_motion / clay_motion / origami / three_3d.",
                flush=True,
            )
            break

    return diversify_motion_cues(accepted)


_WORD_TOKEN_RE = re.compile(r"[^a-z0-9$%]+")


def _normalize_word(token: Any) -> str:
    return _WORD_TOKEN_RE.sub("", str(token or "").lower())


def _transcript_words(transcript: Any, clip_start: float, clip_end: float) -> List[Tuple[str, float]]:
    """Word-level (token, start) pairs inside the clip window.

    Segments without word timestamps are interpolated linearly, which is still
    far more precise than the segment start the Phase 3 agent can only see.
    """
    words: List[Tuple[str, float]] = []
    if not isinstance(transcript, dict):
        return words

    segments = transcript.get("segments")
    if not isinstance(segments, list):
        return words

    window_start = clip_start - 0.5
    window_end = clip_end + 0.5

    for segment in segments:
        if not isinstance(segment, dict):
            continue
        try:
            seg_start = float(segment.get("start"))
            seg_end = float(segment.get("end"))
        except (TypeError, ValueError):
            continue
        if seg_end < window_start or seg_start > window_end:
            continue

        raw_words = segment.get("words") or segment.get("w")
        if isinstance(raw_words, list) and raw_words:
            for item in raw_words:
                if isinstance(item, dict):
                    token = item.get("word") or item.get("text")
                    raw_start = item.get("start")
                elif isinstance(item, (list, tuple)) and len(item) >= 2:
                    token, raw_start = item[0], item[1]
                else:
                    continue
                try:
                    word_start = float(raw_start)
                except (TypeError, ValueError):
                    continue
                if word_start < window_start or word_start > window_end:
                    continue
                normalized = _normalize_word(token)
                if normalized:
                    words.append((normalized, word_start))
            continue

        tokens = [token for token in str(segment.get("text") or "").split() if token.strip()]
        if not tokens:
            continue
        span = max(0.0, seg_end - seg_start)
        for index, token in enumerate(tokens):
            word_start = seg_start + span * (index / len(tokens))
            if word_start < window_start or word_start > window_end:
                continue
            normalized = _normalize_word(token)
            if normalized:
                words.append((normalized, word_start))

    words.sort(key=lambda item: item[1])
    return words


def _subsequence_match(window: List[str], needle: List[str]) -> Tuple[int, int]:
    """Greedy in-order match; returns (matched count, index of first match)."""
    matched = 0
    first_index = -1
    for offset, token in enumerate(window):
        if matched < len(needle) and token == needle[matched]:
            if first_index < 0:
                first_index = offset
            matched += 1
    return matched, first_index


_VISUAL_STOPWORDS = {
    "dan", "yang", "di", "ke", "dari", "ini", "itu", "the", "and", "of", "to", "in",
    "a", "an", "for", "on", "with", "vs", "at", "by", "is", "are", "was", "were", "be",
    "as", "it", "its", "atau", "juga", "kita", "kami", "mereka", "dia", "akan", "ada",
    "tidak", "bukan", "dengan", "untuk", "pada", "dalam", "oleh", "sebagai", "jadi",
}

_UNIT_CANONICAL_ALIASES = {
    "jt": "juta",
    "jutaan": "juta",
    "sejuta": "juta",
    "rb": "ribu",
    "ribuan": "ribu",
    "seribu": "ribu",
    "milyar": "miliar",
    "miliaran": "miliar",
    "milyaran": "miliar",
    "semiliar": "miliar",
    "semilyar": "miliar",
    "trilyun": "triliun",
    "triliunan": "triliun",
    "thn": "tahun",
    "th": "tahun",
    "yr": "tahun",
    "yrs": "tahun",
    "tahunan": "tahun",
    "setahun": "tahun",
    "bln": "bulan",
    "bulanan": "bulan",
    "sebulan": "bulan",
    "pct": "persen",
    "percent": "persen",
    "percentage": "persen",
    "%": "persen",
    "sepuluh": "10",
    "sebelas": "11",
    "seratus": "100",
}

_SPOKEN_DIGITS = {
    "satu": 1,
    "dua": 2,
    "tiga": 3,
    "empat": 4,
    "lima": 5,
    "enam": 6,
    "tujuh": 7,
    "delapan": 8,
    "sembilan": 9,
}

_COMPACT_NUM_UNIT_RE = re.compile(r"^(\d+)([a-z%]+)$", re.IGNORECASE)


def _expand_spoken_number_compounds(raw_words: List[str]) -> List[str]:
    """Derive multi-digit numbers from Indonesian spoken compounds ('dua puluh lima' -> '25', 'dua ratus' -> '200')."""
    normed = [_normalize_word(w) for w in raw_words]
    derived: List[str] = []
    idx = 0
    n = len(normed)
    while idx < n:
        w = normed[idx]
        d1 = _SPOKEN_DIGITS.get(w)
        if d1 is not None and idx + 1 < n:
            nxt = normed[idx + 1]
            if nxt == "belas":
                derived.append(str(10 + d1))
                idx += 2
                continue
            if nxt == "puluh":
                val = d1 * 10
                step = 2
                if idx + 2 < n and normed[idx + 2] in _SPOKEN_DIGITS:
                    val += _SPOKEN_DIGITS[normed[idx + 2]]
                    step = 3
                derived.append(str(val))
                idx += step
                continue
            if nxt == "ratus":
                val = d1 * 100
                step = 2
                if idx + 3 < n and normed[idx + 2] in _SPOKEN_DIGITS and normed[idx + 3] == "puluh":
                    val += _SPOKEN_DIGITS[normed[idx + 2]] * 10
                    step = 4
                derived.append(str(val))
                idx += step
                continue
        idx += 1
    return derived


def _canonical_semantic_forms(raw_token: str) -> List[str]:
    """Normalize a word/number/unit into canonical semantic tokens (ID + EN morphology & units).

    Handles inflections ('modalnya' -> 'modal', 'kesiapan' -> 'siap', 'diinvestasikan' -> 'investasi'),
    compact numeric units ('10jt' -> ['10', 'juta'], '1m' -> ['miliar'], '20%' -> ['20', 'persen']),
    spoken numbers ('sepuluh' -> ['10'], 'seratus' -> ['100']),
    and standalone financial unit abbreviations ('jt' -> 'juta', 'rb' -> 'ribu', 'thn' -> 'tahun').
    """
    t = _normalize_word(raw_token)
    if not t:
        return []
    m_num_unit = _COMPACT_NUM_UNIT_RE.match(t)
    if m_num_unit:
        num_part, unit_part = m_num_unit.group(1), m_num_unit.group(2).lower()
        out: List[str] = []
        if len(num_part) >= 2:
            out.append(num_part)
        if unit_part == "m":
            out.append("miliar")
        elif unit_part == "t":
            out.append("triliun")
        elif unit_part == "k":
            out.append("ribu")
        elif unit_part in _UNIT_CANONICAL_ALIASES:
            out.append(_UNIT_CANONICAL_ALIASES[unit_part])
        elif len(unit_part) >= 3 and unit_part not in _VISUAL_STOPWORDS:
            out.append(unit_part)
        return out

    if t in _UNIT_CANONICAL_ALIASES:
        return [_UNIT_CANONICAL_ALIASES[t]]

    if t.isdigit():
        # Preserve multi-digit numbers (10, 20, 30, 100, 400, 2026); skip 1-digit list bullets (1, 2, 3)
        return [t] if len(t) >= 2 else []

    if t in _VISUAL_STOPWORDS:
        return []

    stem = t
    # Strip Indonesian enclitics (-nya, -lah, -kah, -pun) while preserving >= 4-char root
    for suf in ("nya", "lah", "kah", "pun"):
        if stem.endswith(suf) and len(stem) - len(suf) >= 4:
            stem = stem[: -len(suf)]
            break
    # Indonesian nominal circumfix ke-...-an ('kesiapan' -> 'siap', 'kekayaan' -> 'kaya', 'kenaikan' -> 'naik')
    if stem.startswith("ke") and stem.endswith("an") and len(stem) - 4 >= 4:
        stem = stem[2:-2]
    # Indonesian passive/transitive circumfix di-...-kan / -kan ('diinvestasikan' -> 'investasi', 'besarkan' -> 'besar')
    elif stem.startswith("di") and stem.endswith("kan") and len(stem) - 5 >= 4:
        stem = stem[2:-3]
    elif stem.endswith("kan") and len(stem) - 3 >= 5:
        stem = stem[:-3]
    # Colloquial Indonesian transitive '-in' ('turunin' -> 'turun', 'naikin' -> 'naik')
    elif stem.endswith("in") and len(stem) - 2 >= 4 and stem not in ("disiplin", "mungkin", "kemarin", "bikin"):
        stem = stem[:-2]
    # Basic English plural '-s' on >= 5-char words ('skills' -> 'skill', 'returns' -> 'return')
    elif stem.endswith("s") and not stem.endswith("ss") and len(stem) >= 5:
        stem = stem[:-1]

    if stem in _UNIT_CANONICAL_ALIASES:
        stem = _UNIT_CANONICAL_ALIASES[stem]
    if stem.isdigit():
        return [stem] if len(stem) >= 2 else []
    if len(stem) < 3 or stem in _VISUAL_STOPWORDS:
        return []
    return [stem]


def _visual_tokens_from_text(raw: Any) -> List[str]:
    text = html_lib.unescape(str(raw or ""))
    text = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", text, flags=re.IGNORECASE | re.DOTALL)
    text = re.sub(r"<[^>]+>", " ", text)
    # Normalize spaced magnitude patterns such as "1 M" / "10 JT" / "1 T" before tokenizing
    text = re.sub(r"\b(\d+)\s+(m|t|jt|rb|k|%)\b", r"\1\2", text, flags=re.IGNORECASE)
    raw_words = re.findall(r"[A-Za-z0-9%]+", text)
    tokens: List[str] = []
    for word in raw_words:
        for form in _canonical_semantic_forms(word):
            if form not in tokens:
                tokens.append(form)
    for num_str in _expand_spoken_number_compounds(raw_words):
        if num_str not in tokens:
            tokens.append(num_str)
    return tokens


def _canonical_window_set(raw_tokens: List[str]) -> set:
    forms: set = set()
    # Also detect adjacent number + unit pairs in transcript ('1' + 'm', '10' + 'jt')
    for idx, tok in enumerate(raw_tokens):
        forms.add(tok)
        for c in _canonical_semantic_forms(tok):
            forms.add(c)
        if tok.isdigit() and idx + 1 < len(raw_tokens):
            nxt = raw_tokens[idx + 1]
            if nxt in ("m", "t", "jt", "rb", "k", "%"):
                for c in _canonical_semantic_forms(tok + nxt):
                    forms.add(c)
    for num_str in _expand_spoken_number_compounds(raw_tokens):
        forms.add(num_str)
    return forms


def _tokens_semantically_match(v_tok: str, window_forms: set) -> bool:
    if v_tok in window_forms:
        return True
    if not v_tok.isdigit() and len(v_tok) >= 5:
        for w_tok in window_forms:
            if not w_tok.isdigit() and len(w_tok) >= 5 and (w_tok.startswith(v_tok) or v_tok.startswith(w_tok)):
                return True
    return False


def _token_pair_equivalent(tok_a: str, tok_b: str) -> bool:
    if tok_a == tok_b:
        return True
    forms_a = set(_canonical_semantic_forms(tok_a))
    forms_b = set(_canonical_semantic_forms(tok_b))
    if forms_a and forms_b:
        if forms_a & forms_b:
            return True
        for fa in forms_a:
            if _tokens_semantically_match(fa, forms_b):
                return True
    return False


def _extract_cue_visual_tokens(cue: Any) -> List[str]:
    """Keywords from the cue's visible copy, used to sanity-check anchor timing."""
    if not isinstance(cue, dict):
        return []
    data = cue.get("data")
    if not isinstance(data, dict):
        return []
    template = str(cue.get("template") or "")
    if template == "custom_html":
        return _visual_tokens_from_text(data.get("html") or "")
    chunks: List[str] = []
    for key in (
        "title", "headline", "kicker", "subline", "stamp", "footnote",
        "left_label", "right_label",
    ):
        value = data.get(key)
        if isinstance(value, str):
            chunks.append(value)
        elif isinstance(value, (int, float)) and not isinstance(value, bool):
            chunks.append(str(value))
    return _visual_tokens_from_text(" ".join(chunks))


def _window_visual_overlap(
    tokens: List[str],
    anchor_index: int,
    needle_len: int,
    visual_tokens: List[str],
    back: int = 4,
    forward: int = 16,
) -> Tuple[int, List[str]]:
    if not visual_tokens:
        return 0, []
    lo = max(0, anchor_index - back)
    hi = min(len(tokens), anchor_index + needle_len + forward)
    window_forms = _canonical_window_set(tokens[lo:hi])
    matched = [token for token in visual_tokens if _tokens_semantically_match(token, window_forms)]
    return len(matched), matched


def _find_strong_visual_matches(
    tokens: List[str],
    haystack: List[Tuple[str, float]],
    visual_tokens: List[str],
    clip_start: float,
    original_offset: float,
    window: int = 12,
    min_separation_sec: float = 3.5,
) -> List[Tuple[float, List[str]]]:
    """Ranked non-overlapping transcript timestamps carrying >= 2 visual keywords."""
    if len(visual_tokens) < 2:
        return []
    raw_hits: List[Tuple[int, float, int, float, List[str]]] = []
    for start in range(0, max(0, len(tokens) - 1)):
        chunk = tokens[start:start + window]
        matched: List[str] = []
        first_offset: Optional[int] = None
        for offset, token in enumerate(chunk):
            tok_forms = _canonical_window_set(chunk[offset:offset + 3])
            tok_only = _canonical_window_set([token])
            hit = next(
                (
                    vt for vt in visual_tokens
                    if _tokens_semantically_match(vt, tok_only)
                    or (vt.isdigit() and vt in tok_forms)
                ),
                None,
            )
            if hit is not None:
                if first_offset is None:
                    first_offset = offset
                if hit not in matched:
                    matched.append(hit)
        if len(matched) < 2 or first_offset is None:
            continue
        first_index = start + first_offset
        candidate_time = haystack[first_index][1]
        distance = abs((candidate_time - clip_start) - original_offset)
        raw_hits.append((-len(matched), distance, first_index, candidate_time, matched))

    if not raw_hits:
        return []
    raw_hits.sort(key=lambda item: item[:3])
    distinct: List[Tuple[float, List[str]]] = []
    for _, _, _, cand_time, matched in raw_hits:
        if all(abs(cand_time - prev_t) >= min_separation_sec for prev_t, _ in distinct):
            distinct.append((cand_time, matched))
            if len(distinct) >= 4:
                break
    return distinct


def _find_strong_visual_match(
    tokens: List[str],
    haystack: List[Tuple[str, float]],
    visual_tokens: List[str],
    clip_start: float,
    original_offset: float,
    window: int = 12,
) -> Optional[Tuple[float, List[str]]]:
    """First token of the tightest transcript window carrying >= 2 visual keywords."""
    matches = _find_strong_visual_matches(
        tokens, haystack, visual_tokens, clip_start, original_offset, window=window
    )
    return matches[0] if matches else None


def _find_anchor_match(
    tokens: List[str],
    haystack: List[Tuple[str, float]],
    needle: List[str],
    original_offset: float,
    clip_start: float,
    visual_tokens: Optional[List[str]] = None,
    forward_window: int = 16,
) -> Dict[str, Any]:
    visual = list(visual_tokens or [])

    def _reanchor_or_none(
        anchor_candidate: Optional[float] = None,
        extra_alts: Optional[List[float]] = None,
    ) -> Optional[Dict[str, Any]]:
        strong_list = _find_strong_visual_matches(
            tokens, haystack, visual, clip_start, original_offset
        )
        if not strong_list:
            return None
        alts: List[float] = [t for t, _ in strong_list[1:]]
        if anchor_candidate is not None and all(abs(anchor_candidate - t) > 0.05 for t in alts):
            alts.append(anchor_candidate)
        for extra in extra_alts or []:
            if all(abs(extra - t) > 0.05 for t in alts):
                alts.append(extra)
        return {
            "start": strong_list[0][0],
            "reanchored": True,
            "matched": strong_list[0][1],
            "anchor_start": anchor_candidate,
            "alt_starts": alts,
        }

    exact_positions = [
        index for index in range(0, len(tokens) - len(needle) + 1)
        if tokens[index:index + len(needle)] == needle
    ]
    if not exact_positions and needle:
        # Stem/unit-aware contiguous fallback ('modal 10 jt' <-> 'modalnya 10 juta')
        exact_positions = [
            index for index in range(0, len(tokens) - len(needle) + 1)
            if all(_token_pair_equivalent(tokens[index + k], needle[k]) for k in range(len(needle)))
        ]
    if exact_positions:
        scored = []
        for index in exact_positions:
            overlap, matched = _window_visual_overlap(
                tokens, index, len(needle), visual, forward=forward_window
            )
            candidate = haystack[index][1]
            distance = abs((candidate - clip_start) - original_offset)
            scored.append((overlap, -distance, candidate, matched))
        scored.sort(key=lambda item: (item[0], item[1]), reverse=True)
        best = scored[0]
        other_exact = [item[2] for item in scored[1:] if item[0] > 0 or not visual]
        if visual:
            ambiguous = len(exact_positions) > 1
            should_reanchor = best[0] == 0
            if ambiguous and not should_reanchor:
                strong_list = _find_strong_visual_matches(
                    tokens, haystack, visual, clip_start, original_offset
                )
                if strong_list and len(strong_list[0][1]) > best[0]:
                    alts = [t for t, _ in strong_list[1:]] + [best[2]] + other_exact
                    return {
                        "start": strong_list[0][0],
                        "reanchored": True,
                        "matched": strong_list[0][1],
                        "anchor_start": best[2],
                        "alt_starts": alts,
                    }
            if should_reanchor:
                reanchor = _reanchor_or_none(best[2], other_exact)
                if reanchor:
                    return reanchor
        return {
            "start": best[2],
            "reanchored": False,
            "matched": best[3],
            "anchor_start": best[2],
            "alt_starts": other_exact,
        }

    if len(needle) < 2:
        reanchor = _reanchor_or_none() if visual else None
        if reanchor:
            return reanchor
        return {"start": None, "reanchored": False, "matched": [], "anchor_start": None, "alt_starts": []}

    window_size = len(needle) + 2
    best_fuzzy: Optional[Tuple[float, int, float, float, List[str]]] = None
    for index in range(0, max(1, len(tokens) - len(needle) + 1)):
        chunk = tokens[index:index + window_size]
        matched_count, first_index = _subsequence_match(chunk, needle)
        if matched_count < 2:
            # Retry subsequence with canonical stem/unit equivalence
            m_eq = 0
            f_eq = -1
            for offset, tok in enumerate(chunk):
                if m_eq < len(needle) and _token_pair_equivalent(tok, needle[m_eq]):
                    if f_eq < 0:
                        f_eq = offset
                    m_eq += 1
            if m_eq > matched_count:
                matched_count, first_index = m_eq, f_eq
        if matched_count < 2 or first_index < 0:
            continue
        score = matched_count / len(needle)
        if score < 0.6:
            continue
        cand_index = index + first_index
        candidate = haystack[cand_index][1]
        distance = abs((candidate - clip_start) - original_offset)
        overlap, visual_matched = _window_visual_overlap(
            tokens, cand_index, len(needle), visual, forward=forward_window
        )
        key = (score, overlap, -distance)
        if best_fuzzy is None or key > (best_fuzzy[0], best_fuzzy[1], best_fuzzy[2]):
            best_fuzzy = (score, overlap, -distance, candidate, visual_matched)
    if best_fuzzy is None:
        reanchor = _reanchor_or_none() if visual else None
        if reanchor:
            return reanchor
        return {"start": None, "reanchored": False, "matched": [], "anchor_start": None, "alt_starts": []}
    if visual and best_fuzzy[1] == 0:
        reanchor = _reanchor_or_none(best_fuzzy[3])
        if reanchor:
            return reanchor
    return {
        "start": best_fuzzy[3],
        "reanchored": False,
        "matched": best_fuzzy[4],
        "anchor_start": best_fuzzy[3],
        "alt_starts": [],
    }


def _find_anchor_start(
    tokens: List[str],
    haystack: List[Tuple[str, float]],
    needle: List[str],
    original_offset: float,
    clip_start: float,
    visual_tokens: Optional[List[str]] = None,
) -> Optional[float]:
    """Exact contiguous match first, then a fuzzy window match."""
    return _find_anchor_match(
        tokens, haystack, needle, original_offset, clip_start, visual_tokens
    ).get("start")


def _cue_collides_with_list(
    start: float,
    duration: float,
    mode: str,
    placed: List[Dict[str, Any]],
) -> bool:
    for other in placed:
        other_mode = str(other.get("mode") or "cutaway")
        if _cues_can_overlap(mode, other_mode):
            continue
        gap = _motion_gap(mode, other_mode)
        o_start = float(other.get("start_offset") or 0.0)
        o_dur = float(other.get("duration") or 0.0)
        if start < o_start + o_dur + gap and o_start < start + duration + gap:
            return True
    return False


def _resolve_elastic_non_overlapping_offset(
    preferred_offset: float,
    fallback_offsets: List[float],
    duration: float,
    mode: str,
    placed: List[Dict[str, Any]],
    clip_duration: float,
    max_nudge: float = 2.5,
) -> Tuple[float, float]:
    """Resolve a collision-free (offset, duration) after transcript snapping without dropping valid cues.

    Order of preference:
    1. ``preferred_offset`` (or genuine transcript ``fallback_offsets``) as-is if collision-free.
    2. Tail-trim first (up to 0.8s off a preceding cue or self toward ``MOTION_CUE_MIN_DURATION``)
       combined with a bounded elastic nudge (up to ``max_nudge`` forward or 1.2s backward), keeping
       the cue locked to the speaker's sentence while satisfying ``sanitize_motion_cues`` gaps.
       True duplicate cues targeting the exact same spoken phrase (deficit > max_nudge + 0.8s)
       are intentionally NOT teleported away, so ``sanitize_motion_cues`` drops duplicates cleanly.
    """
    mode_min = MOTION_MODE_MIN_START.get(mode, MOTION_CUE_MIN_START)

    def _latest_for(dur: float) -> float:
        return (
            clip_duration - MOTION_CUE_TAIL_GUARD - dur
            if clip_duration > 0
            else float("inf")
        )

    def _clamp(val: float, dur: float = duration) -> float:
        latest = _latest_for(dur)
        clamped = max(mode_min, val)
        if math.isfinite(latest) and latest >= mode_min:
            clamped = min(clamped, latest)
        return round(clamped, 3)

    candidates: List[float] = []
    for raw_c in [preferred_offset] + list(fallback_offsets):
        clamped_c = _clamp(raw_c)
        if all(abs(clamped_c - existing) > 0.02 for existing in candidates):
            candidates.append(clamped_c)

    # Pass 1: exact candidate without nudging
    for cand in candidates:
        latest = _latest_for(duration)
        if math.isfinite(latest) and cand > latest + 1e-6:
            continue
        if not _cue_collides_with_list(cand, duration, mode, placed):
            return cand, round(duration, 3)

    # Pass 2: minimize offset shift via <=0.8s tail trim + bounded elastic nudge
    for cand in candidates:
        blocking_after_end: Optional[float] = None
        blocking_before_cue: Optional[Dict[str, Any]] = None
        blocking_next_start: Optional[float] = None

        for other in placed:
            other_mode = str(other.get("mode") or "cutaway")
            if _cues_can_overlap(mode, other_mode):
                continue
            gap = _motion_gap(mode, other_mode)
            o_start = float(other.get("start_offset") or 0.0)
            o_dur = float(other.get("duration") or 0.0)
            if cand < o_start + o_dur + gap and o_start < cand + duration + gap:
                if cand >= o_start:
                    req = o_start + o_dur + gap
                    if blocking_after_end is None or req > blocking_after_end:
                        blocking_after_end = req
                        blocking_before_cue = other
                else:
                    if blocking_next_start is None or o_start < blocking_next_start:
                        blocking_next_start = o_start - gap

        # Case 2A: preceding cue's tail+gap intrudes into cand
        if blocking_after_end is not None:
            deficit = blocking_after_end - cand
            if 0 < deficit <= max_nudge + 0.8:
                trim = 0.0
                if blocking_before_cue is not None:
                    o_dur = float(blocking_before_cue.get("duration") or 0.0)
                    # Trim preceding cue tail first (up to 0.8s) to minimize shifting cand!
                    trim = min(0.8, deficit, max(0.0, o_dur - MOTION_CUE_MIN_DURATION))
                new_req = blocking_after_end - trim
                if new_req - cand <= max_nudge:
                    nudged = _clamp(new_req, duration)
                    test_placed = [
                        (
                            dict(p, duration=round(float(p["duration"]) - trim, 3))
                            if p is blocking_before_cue and trim > 0
                            else p
                        )
                        for p in placed
                    ]
                    if nudged >= new_req - 1e-4 and not _cue_collides_with_list(nudged, duration, mode, test_placed):
                        if blocking_before_cue is not None and trim > 0:
                            blocking_before_cue["duration"] = round(
                                float(blocking_before_cue["duration"]) - trim, 3
                            )
                        return nudged, round(duration, 3)

        # Case 2B: cand sits before an already-placed later cue, and cand's tail+gap intrudes
        if blocking_next_start is not None and blocking_after_end is None:
            tail_deficit = (cand + duration) - blocking_next_start
            if 0 < tail_deficit <= 2.0:
                self_trim = min(0.8, tail_deficit, max(0.0, duration - MOTION_CUE_MIN_DURATION))
                new_dur = round(duration - self_trim, 3)
                back_shift = max(0.0, tail_deficit - self_trim)
                if back_shift <= 1.2:
                    nudged = _clamp(cand - back_shift, new_dur)
                    if nudged + new_dur <= blocking_next_start + 1e-4 and not _cue_collides_with_list(
                        nudged, new_dur, mode, placed
                    ):
                        return nudged, new_dur

    return _clamp(preferred_offset), round(duration, 3)


def _find_phrase_time_after(
    tokens: List[str],
    haystack: List[Tuple[str, float]],
    phrase: str,
    min_abs_time: float,
    max_abs_time: float,
) -> Optional[Tuple[float, float]]:
    """Find (first_word_time, last_word_time) for ``phrase`` within [min_abs_time, max_abs_time].

    Uses exact literal match -> stem/unit-equivalent match -> fuzzy subsequence match.
    """
    needle = [token for token in (_normalize_word(word) for word in str(phrase or "").split()) if token]
    if not needle or not haystack:
        return None

    in_range = [
        idx for idx, (_, t_val) in enumerate(haystack)
        if min_abs_time <= t_val <= max_abs_time
    ]
    if not in_range:
        return None
    lo, hi = in_range[0], in_range[-1]

    # 1. Literal contiguous match
    for idx in range(lo, hi - len(needle) + 2):
        if idx + len(needle) <= len(tokens) and tokens[idx:idx + len(needle)] == needle:
            return haystack[idx][1], haystack[idx + len(needle) - 1][1]

    # 2. Stem/unit-equivalent contiguous match ('modal 10 jt' <-> 'modalnya sepuluh juta')
    for idx in range(lo, hi - len(needle) + 2):
        if idx + len(needle) <= len(tokens) and all(
            _token_pair_equivalent(tokens[idx + k], needle[k]) for k in range(len(needle))
        ):
            return haystack[idx][1], haystack[idx + len(needle) - 1][1]

    if len(needle) < 2:
        return None

    # 3. Fuzzy subsequence within [lo, hi]
    win = len(needle) + 2
    best: Optional[Tuple[float, int, float, float]] = None
    for idx in range(lo, max(lo + 1, hi - len(needle) + 2)):
        chunk = tokens[idx:min(len(tokens), idx + win)]
        m_cnt, first_off = _subsequence_match(chunk, needle)
        last_off = first_off
        if m_cnt < 2:
            m_eq, f_eq, l_eq = 0, -1, -1
            for off, tok in enumerate(chunk):
                if m_eq < len(needle) and _token_pair_equivalent(tok, needle[m_eq]):
                    if f_eq < 0:
                        f_eq = off
                    l_eq = off
                    m_eq += 1
            if m_eq > m_cnt:
                m_cnt, first_off, last_off = m_eq, f_eq, l_eq
        else:
            # Find last matched token offset
            rem = 0
            for off, tok in enumerate(chunk):
                if rem < len(needle) and tok == needle[rem]:
                    last_off = off
                    rem += 1
        if m_cnt < 2 or first_off < 0:
            continue
        score = m_cnt / len(needle)
        if score < 0.6:
            continue
        cand_start = haystack[idx + first_off][1]
        cand_end = haystack[min(len(haystack) - 1, idx + max(first_off, last_off))][1]
        key = (score, -idx)
        if best is None or key > (best[0], best[1]):
            best = (score, -idx, cand_start, cand_end)
    if best is None:
        return None
    return best[2], best[3]


def _autofill_beat_dead_air(
    cue_id: str,
    beats: List[Dict[str, Any]],
    duration: float,
) -> List[Dict[str, Any]]:
    """Auto-insert up to 2 micro-beats when visual holds exceed 2.6s so dead air never occurs.

    Only the first auto-inserted micro-beat carries a soft ``ui_click`` SFX; any second
    one is visual-only (triggers host camera pulse in render-service without audio spam).
    """
    if not beats or duration <= MOTION_CUE_MIN_DURATION:
        return beats

    timed = sorted(
        [b for b in beats if isinstance(b.get("offset_sec"), (int, float))],
        key=lambda b: float(b["offset_sec"]),
    )
    untimed = [b for b in beats if not isinstance(b.get("offset_sec"), (int, float))]
    if not timed:
        return beats

    existing_ids = {str(b.get("id") or "") for b in beats}
    inserted: List[Dict[str, Any]] = []

    def _add_micro(mid_t: float) -> None:
        if len(inserted) >= MOTION_BEAT_AUTOFILL_MAX:
            return
        if len(timed) + len(untimed) + len(inserted) >= MOTION_BEAT_MAX_COUNT:
            return
        clamped = round(max(0.55, min(duration - 0.65, mid_t)), 3)
        if any(abs(clamped - float(b["offset_sec"])) < 0.8 for b in timed + inserted):
            return
        idx = len(inserted) + 1
        bid = f"auto_micro_{idx}"
        while bid in existing_ids:
            idx += 1
            bid = f"auto_micro_{idx}"
        existing_ids.add(bid)
        micro: Dict[str, Any] = {
            "id": bid,
            "offset_sec": clamped,
            "kind": "micro",
        }
        # Only first synthetic micro-beat gets soft ui_click to prevent audio spam
        if len(inserted) == 0:
            micro["sfx"] = "ui_click"
        inserted.append(micro)

    # 1. Opening hold before first beat
    if float(timed[0]["offset_sec"]) > MOTION_BEAT_AUTOFILL_GAP:
        _add_micro(float(timed[0]["offset_sec"]) * 0.5)

    # 2. Consecutive gaps between beats (largest gaps prioritized first)
    gap_candidates: List[Tuple[float, float]] = []
    for i in range(1, len(timed)):
        t_prev = float(timed[i - 1]["offset_sec"])
        t_cur = float(timed[i]["offset_sec"])
        gap = t_cur - t_prev
        if gap > MOTION_BEAT_AUTOFILL_GAP:
            gap_candidates.append((gap, (t_prev + t_cur) * 0.5))
    gap_candidates.sort(key=lambda item: item[0], reverse=True)
    for _, mid_t in gap_candidates:
        _add_micro(mid_t)

    # 3. Trailing hold after last beat before exit
    last_t = float(timed[-1]["offset_sec"])
    if (duration - 0.45) - last_t > MOTION_BEAT_AUTOFILL_GAP:
        _add_micro((last_t + (duration - 0.45)) * 0.5)

    if not inserted:
        return beats

    merged = sorted(timed + inserted, key=lambda b: float(b["offset_sec"])) + untimed
    print(
        f"✨ [motion-beats] {cue_id} auto-filled {len(inserted)} micro-beat(s) to prevent dead air.",
        flush=True,
    )
    return merged


def _next_word_time_after(haystack: List[Tuple[str, float]], abs_time: float) -> Optional[float]:
    for _, t_val in haystack:
        if t_val > abs_time + 0.05:
            return t_val
    return None


def _resolve_story_beats_and_duration(
    cue: Dict[str, Any],
    start_offset: float,
    cur_duration: float,
    tokens: List[str],
    haystack: List[Tuple[str, float]],
    clip_start: float,
    clip_end: float,
    clip_duration: float,
) -> Tuple[float, Optional[List[Dict[str, Any]]]]:
    """Resolve word-synced relative offsets for ``beats`` and expand ``duration`` to ``end_anchor_phrase``."""
    raw_beats = cue.get("beats")
    end_anchor = str(cue.get("end_anchor_phrase") or "").strip()
    if not raw_beats and not end_anchor:
        return cur_duration, None

    cue_abs_start = clip_start + start_offset
    max_story_end_abs = min(
        clip_end - MOTION_CUE_TAIL_GUARD,
        cue_abs_start + MOTION_CUE_STORY_MAX_DURATION,
    )
    resolved_beats: Optional[List[Dict[str, Any]]] = None
    max_beat_offset: Optional[float] = None
    resolved_count = 0

    if isinstance(raw_beats, list) and raw_beats:
        resolved_beats = []
        cursor_abs = cue_abs_start - 0.35
        for item in raw_beats:
            beat = dict(item)
            b_anchor = str(beat.get("anchor_phrase") or "").strip()
            if b_anchor:
                found = _find_phrase_time_after(
                    tokens, haystack, b_anchor, cursor_abs, max_story_end_abs
                )
                if found is not None:
                    b_start, _ = found
                    rel = round(max(0.0, b_start - cue_abs_start - 0.10), 3)
                    beat["offset_sec"] = min(MOTION_CUE_STORY_MAX_DURATION, rel)
                    cursor_abs = max(cursor_abs, b_start + 0.08)
                    resolved_count += 1
            if isinstance(beat.get("offset_sec"), (int, float)):
                off_val = float(beat["offset_sec"])
                if max_beat_offset is None or off_val > max_beat_offset:
                    max_beat_offset = off_val
            resolved_beats.append(beat)

    target_dur = cur_duration
    is_story_cue = bool(end_anchor) or (resolved_beats is not None and len(resolved_beats) >= 2)
    if is_story_cue:
        candidates = []
        end_word_cap: Optional[float] = None
        if end_anchor:
            end_found = _find_phrase_time_after(
                tokens, haystack, end_anchor, cue_abs_start + 0.8, max_story_end_abs
            )
            if end_found is not None:
                _, end_last_word = end_found
                tight_end = (end_last_word - cue_abs_start) + 0.45
                nxt = _next_word_time_after(haystack, end_last_word)
                if nxt is not None and (nxt - end_last_word) >= 0.35:
                    # Stop cleanly inside the natural breath before the next sentence starts
                    tight_end = min(tight_end, (nxt - cue_abs_start) - 0.05)
                end_word_cap = round(max(MOTION_CUE_MIN_DURATION, tight_end), 3)
                candidates.append(end_word_cap)
        if max_beat_offset is not None:
            candidates.append(round(max_beat_offset + 0.75, 3))
        if not candidates:
            candidates.append(cur_duration)

        desired = max(candidates)
        if end_word_cap is not None and desired > end_word_cap + 0.5:
            desired = round(end_word_cap + 0.5, 3)

        available = (
            max(MOTION_CUE_MIN_DURATION, clip_duration - start_offset - MOTION_CUE_TAIL_GUARD)
            if clip_duration > 0
            else MOTION_CUE_STORY_MAX_DURATION
        )
        upper = min(MOTION_CUE_STORY_MAX_DURATION, available)
        target_dur = round(min(upper, max(MOTION_CUE_MIN_DURATION, desired)), 3)

    if resolved_beats:
        resolved_beats = _autofill_beat_dead_air(
            str(cue.get("id") or "cue"), resolved_beats, target_dur
        )
        if resolved_count > 0 or abs(target_dur - cur_duration) >= 0.05:
            print(
                f"🎬 [motion-beats] {cue.get('id')} synced {resolved_count}/{len(resolved_beats)} beat(s), "
                f"duration {cur_duration}s -> {target_dur}s",
                flush=True,
            )
        _warn_beat_dead_air(str(cue.get("id") or "cue"), resolved_beats, target_dur)

    return target_dur, resolved_beats


def snap_motion_cues_to_transcript(
    cues: Any,
    transcript: Optional[Dict[str, Any]],
    clip_start: float,
    clip_end: float,
    lead_in: float = MOTION_CUE_LEAD_IN,
) -> List[Dict[str, Any]]:
    """Move every cue to the exact moment its anchor phrase is spoken.

    A missed anchor keeps the curated offset, so a cue is never lost because
    the phrase was not found. Re-anchoring and snapping are collision-aware so
    moving one cue never needlessly causes ``sanitize_motion_cues`` to drop it.
    Multi-beat story cues also resolve per-beat ``offset_sec`` and speech-driven
    ``duration`` directly from transcript word timestamps.
    """
    if not isinstance(cues, list) or not cues:
        return []

    try:
        clip_start = float(clip_start)
        clip_end = float(clip_end)
    except (TypeError, ValueError):
        return sanitize_motion_cues(cues)

    clip_duration = max(0.0, clip_end - clip_start)
    cleaned = sanitize_motion_cues(cues, clip_duration=clip_duration)
    if not cleaned:
        return []

    haystack = _transcript_words(transcript, clip_start, clip_end)
    if not haystack:
        return cleaned

    tokens = [token for token, _ in haystack]
    updated: List[Dict[str, Any]] = []

    for cue in cleaned:
        anchor = str(cue.get("anchor_phrase") or "").strip()
        needle = [token for token in (_normalize_word(word) for word in anchor.split()) if token]
        old_offset = float(cue.get("start_offset") or 0.0)
        mode = str(cue.get("mode") or "cutaway")
        duration = float(cue.get("duration") or MOTION_CUE_MIN_DURATION)
        mode_min = MOTION_MODE_MIN_START.get(mode, MOTION_CUE_MIN_START)

        if not anchor or not needle:
            resolved_same, resolved_dur = _resolve_elastic_non_overlapping_offset(
                old_offset, [], duration, mode, updated, clip_duration
            )
            snapped = dict(cue)
            snapped["start_offset"] = resolved_same
            final_dur, resolved_beats = _resolve_story_beats_and_duration(
                snapped, resolved_same, resolved_dur, tokens, haystack, clip_start, clip_end, clip_duration
            )
            snapped["duration"] = final_dur
            if resolved_beats is not None:
                snapped["beats"] = resolved_beats
            updated.append(snapped)
            continue

        visual_tokens = _extract_cue_visual_tokens(cue)
        is_story = bool(cue.get("end_anchor_phrase")) or (
            isinstance(cue.get("beats"), list) and len(cue["beats"]) >= 2
        )
        match = _find_anchor_match(
            tokens,
            haystack,
            needle,
            old_offset,
            clip_start,
            visual_tokens=visual_tokens,
            forward_window=44 if is_story else 16,
        )
        match_start = match.get("start")
        if match_start is None:
            resolved_same, resolved_dur = _resolve_elastic_non_overlapping_offset(
                old_offset, [], duration, mode, updated, clip_duration
            )
            snapped = dict(cue)
            snapped["start_offset"] = resolved_same
            final_dur, resolved_beats = _resolve_story_beats_and_duration(
                snapped, resolved_same, resolved_dur, tokens, haystack, clip_start, clip_end, clip_duration
            )
            snapped["duration"] = final_dur
            if resolved_beats is not None:
                snapped["beats"] = resolved_beats
            updated.append(snapped)
            continue

        cue_lead_in = _motion_lead_in(cue.get("lead_in"))
        if cue_lead_in is None:
            cue_lead_in = lead_in
        preferred_offset = round(max(mode_min, match_start - clip_start - cue_lead_in), 3)

        fallbacks: List[float] = []
        for alt_t in match.get("alt_starts") or []:
            fallbacks.append(round(max(mode_min, float(alt_t) - clip_start - cue_lead_in), 3))
        if match.get("reanchored") and match.get("anchor_start") is None:
            # Visual-only fallback when anchor_phrase was not found: keep curated offset if all visual windows collide
            fallbacks.append(old_offset)

        new_offset, new_duration = _resolve_elastic_non_overlapping_offset(
            preferred_offset, fallbacks, duration, mode, updated, clip_duration
        )

        anchor_only_start = match.get("anchor_start")
        anchor_only_offset = (
            round(max(mode_min, float(anchor_only_start) - clip_start - cue_lead_in), 3)
            if anchor_only_start is not None
            else None
        )
        fell_back_to_anchor_or_curated = (
            (anchor_only_offset is not None and abs(new_offset - anchor_only_offset) < 0.05)
            or (match.get("anchor_start") is None and abs(new_offset - old_offset) < 0.05 and abs(preferred_offset - old_offset) >= 0.5)
        )
        used_reanchor = bool(match.get("reanchored")) and not fell_back_to_anchor_or_curated
        if used_reanchor:
            print(
                f"[motion-sync] {cue.get('id')} re-anchored {old_offset}s -> {new_offset}s "
                f"(anchor={anchor!r} mismatched visual; matched visual tokens={match.get('matched')})",
                flush=True,
            )
        else:
            print(
                f"🎯 [motion-sync] {cue.get('id')} snapped {old_offset}s -> {new_offset}s "
                f"(anchor={anchor!r})",
                flush=True,
            )
        snapped = dict(cue)
        snapped["start_offset"] = new_offset
        final_dur, resolved_beats = _resolve_story_beats_and_duration(
            snapped, new_offset, new_duration, tokens, haystack, clip_start, clip_end, clip_duration
        )
        snapped["duration"] = final_dur
        if resolved_beats is not None:
            snapped["beats"] = resolved_beats
        updated.append(snapped)

    return sanitize_motion_cues(updated, clip_duration=clip_duration)


def _latest_hook_file() -> str:
    out_env = os.environ.get("OUTPUT_DIR", "").strip()
    if out_env:
        return os.path.join(out_env, "latest_agent_hook.json")
    return LATEST_HOOK_FILE


def _normalize_url(url: str) -> str:
    cleaned = (url or "").strip().rstrip("/")
    if not cleaned.startswith(("http://", "https://")):
        return ""
    return cleaned


def _session_file_candidates(session_file: Optional[str] = None) -> List[str]:
    if session_file:
        return [session_file]
    env_path = os.environ.get("COLAB_SESSION_FILE", "").strip()
    candidates = []
    if env_path:
        candidates.append(env_path)
    candidates.append(COLAB_SESSION_FILE)
    return candidates


def load_colab_session(session_file: Optional[str] = None) -> Optional[Dict[str, str]]:
    """Load active remote Colab backend URL & token from env vars or .cache/colab_session.json."""
    env_url = _normalize_url(
        os.environ.get("AGENT_HOOK_REMOTE_URL") or os.environ.get("COLAB_BACKEND_URL") or ""
    )
    if env_url:
        return {
            "url": env_url,
            "token": (os.environ.get("AGENT_HOOK_TOKEN") or "").strip(),
            "source": "env",
        }

    for path in _session_file_candidates(session_file):
        if not os.path.isfile(path):
            continue
        try:
            with open(path, "r", encoding="utf-8-sig") as f:
                data = json.load(f)
            url = _normalize_url(str(data.get("url") or ""))
            if url:
                return {
                    "url": url,
                    "token": str(data.get("token") or "").strip(),
                    "source": path,
                }
        except (OSError, json.JSONDecodeError, AttributeError):
            continue
    return None


def save_colab_session(url: str, token: str = "", session_file: Optional[str] = None) -> str:
    """Persist active Colab tunnel URL and hook token for auto-switch detection."""
    clean_url = _normalize_url(url)
    if not clean_url:
        raise ValueError("Colab URL must start with http:// or https://")
    target = session_file or COLAB_SESSION_FILE
    os.makedirs(os.path.dirname(os.path.abspath(target)), exist_ok=True)
    payload = {
        "url": clean_url,
        "token": (token or "").strip(),
        "updated_at": time.time(),
    }
    tmp = f"{target}.tmp.{os.getpid()}.{int(time.time() * 1000)}"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, target)
    _HEALTH_CACHE.pop(clean_url, None)
    return target


def clear_colab_session(session_file: Optional[str] = None) -> bool:
    """Remove saved Colab session so watchers auto-switch back to local mode."""
    target = session_file or COLAB_SESSION_FILE
    _HEALTH_CACHE.clear()
    if os.path.isfile(target):
        try:
            os.remove(target)
            return True
        except OSError:
            return False
    return False


def _probe_remote_health(url: str, timeout: float = 3.0, force: bool = False) -> bool:
    """Check if the remote Colab backend responds 200 on /health (TTL-cached)."""
    now = time.time()
    if not force:
        cached = _HEALTH_CACHE.get(url)
        if cached and (now - cached[0]) < _HEALTH_CACHE_TTL:
            return cached[1]
    try:
        import httpx

        resp = httpx.get(
            f"{url}/health",
            timeout=timeout,
            follow_redirects=True,
            headers={
                "User-Agent": "ShortsCraft-HookBridge/1.0",
                "ngrok-skip-browser-warning": "1",
                "bypass-tunnel-reminder": "true",
                "X-Pinggy-No-Screen": "1",
            },
        )
        ok = resp.status_code == 200
    except Exception:
        ok = False
    _HEALTH_CACHE[url] = (now, ok)
    return ok


def resolve_hook_target(
    mode: Optional[str] = None,
    probe_health: bool = True,
    session_file: Optional[str] = None,
) -> Dict[str, Any]:
    """Determine whether hooks should use local filesystem or remote Colab Mode 2."""
    effective = (mode or os.environ.get("AGENT_HOOK_MODE") or "auto").strip().lower()
    if effective == "local":
        return {"mode": "local", "url": None, "token": "", "healthy": True, "reason": "forced_local"}

    session = load_colab_session(session_file=session_file)
    if effective == "remote":
        if not session:
            return {
                "mode": "remote",
                "url": None,
                "token": "",
                "healthy": False,
                "reason": "remote_unconfigured",
            }
        healthy = _probe_remote_health(session["url"]) if probe_health else True
        return {
            "mode": "remote",
            "url": session["url"],
            "token": session.get("token", ""),
            "healthy": healthy,
            "reason": "forced_remote" if healthy else "remote_unreachable",
        }

    # Auto mode: switch to Colab only when a session exists and responds to /health
    if not session:
        return {"mode": "local", "url": None, "token": "", "healthy": True, "reason": "no_colab_session"}

    if probe_health and not _probe_remote_health(session["url"]):
        return {
            "mode": "local",
            "url": session["url"],
            "token": session.get("token", ""),
            "healthy": False,
            "reason": "colab_unreachable_fallback_local",
        }

    return {
        "mode": "remote",
        "url": session["url"],
        "token": session.get("token", ""),
        "healthy": True,
        "reason": "colab_active",
    }


def _remote_headers(token: str = "") -> Dict[str, str]:
    headers = {
        "User-Agent": "ShortsCraft-HookBridge/1.0",
        "Accept": "application/json",
        "ngrok-skip-browser-warning": "1",
        "bypass-tunnel-reminder": "true",
        "X-Pinggy-No-Screen": "1",
    }
    clean = (token or "").strip()
    if clean:
        headers["X-Agent-Hook-Token"] = clean
    return headers


def _remote_request(
    method: str,
    url: str,
    token: str = "",
    json_body: Optional[Dict[str, Any]] = None,
    timeout: float = 15.0,
    max_attempts: int = 3,
) -> Dict[str, Any]:
    """Perform a resilient HTTP request against the remote Colab hook API."""
    import httpx

    last_err: Optional[Exception] = None
    for attempt in range(1, max_attempts + 1):
        try:
            resp = httpx.request(
                method,
                url,
                headers=_remote_headers(token),
                json=json_body,
                timeout=timeout,
                follow_redirects=True,
            )
            if resp.status_code in (401, 403):
                raise PermissionError(
                    f"Colab hook auth failed ({resp.status_code}). Check AGENT_HOOK_TOKEN / re-run start_fe_colab.bat."
                )
            if resp.status_code == 404:
                raise FileNotFoundError(f"Remote hook resource not found: {url}")
            if resp.status_code in (502, 503, 504, 524) and attempt < max_attempts:
                time.sleep(float(attempt))
                continue
            if resp.status_code >= 400:
                detail = resp.text[:240]
                raise RuntimeError(f"Colab hook API error {resp.status_code}: {detail}")
            return resp.json() if resp.content else {}
        except (PermissionError, FileNotFoundError):
            raise
        except (httpx.ConnectError, httpx.TimeoutException, httpx.RemoteProtocolError) as exc:
            last_err = exc
            if attempt < max_attempts:
                time.sleep(float(attempt))
                continue
            raise ConnectionError(f"Cannot reach Colab backend at {url}: {exc}") from exc
    raise ConnectionError(f"Colab request failed after {max_attempts} attempts: {last_err}")


def write_colab_origin(output_dir: str, remote_url: str, token: str, job_id: str) -> str:
    """Record remote Colab origin inside a mirrored local job directory."""
    os.makedirs(output_dir, exist_ok=True)
    path = os.path.join(output_dir, COLAB_ORIGIN_FILE)
    payload = {
        "remote_url": _normalize_url(remote_url),
        "token": (token or "").strip(),
        "job_id": job_id,
        "updated_at": time.time(),
    }
    with open(path, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)
    return path


def read_colab_origin(output_dir: str) -> Optional[Dict[str, str]]:
    """Return remote origin info if this local directory mirrors a Colab job."""
    if not output_dir:
        return None
    path = os.path.join(output_dir, COLAB_ORIGIN_FILE)
    if not os.path.isfile(path):
        return None
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        url = _normalize_url(str(data.get("remote_url") or ""))
        job_id = str(data.get("job_id") or os.path.basename(os.path.abspath(output_dir))).strip()
        if not url or not job_id:
            return None
        # Prefer refreshed tunnel URL/token from active session if available
        live = load_colab_session()
        if live and live.get("url"):
            return {
                "remote_url": live["url"],
                "token": live.get("token") or str(data.get("token") or ""),
                "job_id": job_id,
            }
        return {
            "remote_url": url,
            "token": str(data.get("token") or ""),
            "job_id": job_id,
        }
    except (OSError, json.JSONDecodeError, AttributeError):
        return None


def _resolve_remote_for_job(output_dir: str, mode: Optional[str]) -> Optional[Dict[str, str]]:
    effective = (mode or os.environ.get("AGENT_HOOK_MODE") or "auto").strip().lower()
    if effective == "local":
        return None

    origin = read_colab_origin(output_dir)
    if origin:
        return origin

    if effective == "remote":
        session = load_colab_session()
        if session and session.get("url"):
            return {
                "remote_url": session["url"],
                "token": session.get("token", ""),
                "job_id": os.path.basename(os.path.abspath(output_dir)),
            }
    return None


# ---------------------------------------------------------------------------
# Context enrichment for agent_transcript_ready.json (v2 payload).
#
# Every helper below is fail-open: a missing keyframe, an unreadable audio
# track or a broken blueprint must never break the pipeline, so each one
# returns an empty/neutral value instead of raising.
# ---------------------------------------------------------------------------

_TRUTHY_ENV = ("1", "true", "yes")
# Where the three lightweight speaker frames land inside the source video.
KEYFRAME_POSITIONS = (10, 35, 65)
KEYFRAME_WIDTH = 480
KEYFRAME_TIMEOUT = 10.0
# A compact word index is capped per segment so a 3 hour podcast cannot blow
# the payload up.
MAX_WORDS_PER_SEGMENT = 240
AUDIO_PEAK_LIMIT = 15
AUDIO_PEAK_MIN_GAP = 3.0
AUDIO_PEAK_SAMPLE_RATE = 4000
AUDIO_PEAKS_DEFAULT_TIMEOUT = 45.0
CHAPTER_OUTLINE_MIN_DURATION = 1800.0
CHAPTER_BLOCK_SECONDS = 720.0
MAX_CHAPTERS = 40
MAX_BLUEPRINT_CHARS = 32 * 1024
# Added on top of the v1 payload; dropped again if a value cannot be serialized.
_ENRICHMENT_KEYS = (
    "detected_language",
    "video_meta",
    "job_settings",
    "runtime_capabilities",
    "hypit_blueprint",
    "speaker_keyframes",
    "audio_peaks",
    "chapter_outline",
    "speaker_turns",
)

_QUESTION_RE = re.compile(
    r"\b(apa|apakah|kenapa|mengapa|bagaimana|gimana|siapa|kapan|dimana|di mana|"
    r"berapa|what|why|how|who|when|where|which)\b",
    re.IGNORECASE,
)


def _env_flag(name: str, default: bool = False) -> bool:
    """True when the env var carries one of the accepted truthy spellings."""
    raw = os.environ.get(name)
    if raw is None or not str(raw).strip():
        return default
    return str(raw).strip().lower() in _TRUTHY_ENV


def _motion_graphics_enabled() -> bool:
    """Motion graphics are on unless the render path was told to skip them."""
    raw = (os.environ.get("MOTION_GRAPHICS", "1") or "1").strip().lower()
    return raw not in ("0", "false", "no")


def _read_json_file(path: str) -> Optional[Any]:
    """Read a JSON document, returning None for anything unreadable."""
    if not path or not os.path.isfile(path):
        return None
    try:
        with open(path, "r", encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, json.JSONDecodeError, UnicodeDecodeError, ValueError):
        return None


def _first_float(source: Dict[str, Any], keys: Tuple[str, ...]) -> Optional[float]:
    for key in keys:
        value = source.get(key)
        if isinstance(value, bool):
            continue
        try:
            number = float(value)
        except (TypeError, ValueError):
            continue
        if math.isfinite(number):
            return number
    return None


def _collect_job_settings() -> Dict[str, Any]:
    """The settings this job actually runs with, read from the active env."""
    try:
        preset = (os.environ.get("CAPTION_PRESET", "kinetic") or "kinetic").strip().lower()
        hook_style = (os.environ.get("AUTO_HOOK_STYLE", "classic") or "classic").strip()
        output_format = (os.environ.get("OUTPUT_FORMAT", "auto") or "auto").strip().lower()
        return {
            "caption_preset": preset or "kinetic",
            "motion_graphics": _motion_graphics_enabled(),
            "illustration_only": illustration_only_enabled(),
            "auto_hook": _env_flag("AUTO_HOOK"),
            "auto_hook_style": hook_style or "classic",
            "side_punch": _env_flag("SIDE_PUNCH"),
            "output_format": output_format or "auto",
            "threejs_enabled": threejs_enabled(),
        }
    except Exception:
        return {
            "caption_preset": "kinetic",
            "motion_graphics": True,
            "illustration_only": False,
            "auto_hook": False,
            "auto_hook_style": "classic",
            "side_punch": False,
            "output_format": "auto",
            "threejs_enabled": False,
        }


def _collect_runtime_capabilities() -> Dict[str, Any]:
    """What the renderer can actually do, so the agent never has to guess."""
    try:
        styles = [style for style in MOTION_STYLES if style != "three_3d"]
        if threejs_enabled():
            styles.append("three_3d")

        raw_cap = (os.environ.get("BANG_MOTION_MAX_CUES", "") or "").strip().lower()
        cap: Optional[Any] = None
        if raw_cap == "auto":
            cap = "auto"
        elif raw_cap:
            try:
                value = int(raw_cap)
            except ValueError:
                value = 0
            cap = value if value > 0 else None

        return {
            "motion_styles": styles,
            "smart_sfx_enabled": _env_flag("ENABLE_SMART_SFX"),
            "max_cues_per_clip": cap,
        }
    except Exception:
        return {"motion_styles": list(MOTION_STYLES), "smart_sfx_enabled": False, "max_cues_per_clip": None}


def _extract_speaker_keyframes(video_path: Optional[str], output_dir: str, duration: Any) -> List[str]:
    """Up to three small JPEG frames of the speaker, at 10% / 35% / 65%.

    Fail-open by design: no video, no ffmpeg, a timeout or a broken frame
    simply yields a shorter list (possibly empty) and never raises.
    """
    frames: List[str] = []
    if not video_path or not output_dir:
        return frames
    try:
        total = float(duration)
    except (TypeError, ValueError):
        return frames
    if not math.isfinite(total) or total <= 0:
        return frames
    if not os.path.isfile(video_path):
        return frames

    keyframe_dir = os.path.join(output_dir, "keyframes")
    try:
        os.makedirs(keyframe_dir, exist_ok=True)
    except OSError:
        return frames

    for pct in KEYFRAME_POSITIONS:
        name = f"frame_{pct}pct.jpg"
        target = os.path.join(keyframe_dir, name)
        seek = max(0.0, min(total - 0.1, total * pct / 100.0))
        cmd = [
            "ffmpeg", "-hide_banner", "-nostdin", "-loglevel", "error", "-y",
            "-ss", f"{seek:.2f}", "-i", video_path,
            "-frames:v", "1",
            "-vf", f"scale={KEYFRAME_WIDTH}:-2",
            "-q:v", "5",
            "-f", "image2", target,
        ]
        try:
            subprocess.run(
                cmd,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=KEYFRAME_TIMEOUT,
                check=False,
            )
        except Exception:
            continue
        try:
            if os.path.isfile(target) and os.path.getsize(target) > 0:
                frames.append(f"keyframes/{name}")
        except OSError:
            continue
    return frames


def _load_hypit_blueprint(output_dir: str) -> Optional[Dict[str, Any]]:
    """Hypit Clone blueprint from the env (JSON or path) or the job folder."""
    try:
        raw = (os.environ.get("HYPIT_BLUEPRINT") or "").strip()
        data: Optional[Any] = None
        if raw.startswith("{"):
            try:
                data = json.loads(raw)
            except json.JSONDecodeError:
                data = None
        elif raw:
            data = _read_json_file(raw)
        if data is None and output_dir:
            data = _read_json_file(os.path.join(output_dir, "hypit_blueprint.json"))
        if not isinstance(data, dict):
            return None
        try:
            serialized = json.dumps(data, ensure_ascii=False)
        except (TypeError, ValueError):
            return None
        if len(serialized) > MAX_BLUEPRINT_CHARS:
            keep = ("meta", "archetype", "payoff_window_sec", "structure", "title")
            trimmed = {key: data[key] for key in keep if key in data}
            trimmed["truncated"] = True
            return trimmed
        return data
    except Exception:
        return None


def _normalize_video_meta(video_meta: Optional[Dict[str, Any]], output_dir: str = "") -> Dict[str, Any]:
    """Channel, description snippet and chapters, from yt-dlp style metadata."""
    try:
        raw = video_meta if isinstance(video_meta, dict) else None
        if raw is None and output_dir:
            raw = _read_json_file(os.path.join(output_dir, "source_metadata.json"))
            if raw is None:
                try:
                    names = sorted(os.listdir(output_dir))
                except OSError:
                    names = []
                for name in names:
                    if name.endswith(".info.json"):
                        candidate = _read_json_file(os.path.join(output_dir, name))
                        if isinstance(candidate, dict):
                            raw = candidate
                            break
        if not isinstance(raw, dict):
            return {}

        meta: Dict[str, Any] = {}
        channel = raw.get("channel") or raw.get("uploader") or raw.get("uploader_id")
        if isinstance(channel, str) and channel.strip():
            meta["channel"] = channel.strip()[:120]
        title = raw.get("title")
        if isinstance(title, str) and title.strip():
            meta["title"] = title.strip()[:200]

        description = raw.get("description_snippet")
        if not isinstance(description, str):
            description = raw.get("description") or ""
        description = " ".join(str(description).split())
        if description:
            meta["description_snippet"] = description[:500]

        chapters: List[Dict[str, Any]] = []
        for chapter in raw.get("chapters") or []:
            if not isinstance(chapter, dict):
                continue
            start = _first_float(chapter, ("start", "start_time"))
            if start is None:
                continue
            end = _first_float(chapter, ("end", "end_time"))
            entry: Dict[str, Any] = {
                "start": round(start, 2),
                "end": round(end, 2) if end is not None else None,
                "title": str(chapter.get("title") or "").strip()[:120],
            }
            chapters.append(entry)
        if chapters:
            meta["chapters"] = chapters[:MAX_CHAPTERS]
        return meta
    except Exception:
        return {}


def _compact_words(raw_words: Any, limit: int = MAX_WORDS_PER_SEGMENT) -> List[List[Any]]:
    """``[[word, start], ...]`` — the word index at ~35% of the full dict size."""
    words: List[List[Any]] = []
    if not isinstance(raw_words, list):
        return words
    for item in raw_words:
        if len(words) >= limit:
            break
        if not isinstance(item, dict):
            continue
        token = item.get("word")
        if not isinstance(token, str) or not token.strip():
            token = item.get("text")
        if not isinstance(token, str):
            continue
        token = token.strip()
        if not token:
            continue
        start = _first_float(item, ("start",))
        if start is None:
            continue
        words.append([token[:40], round(start, 2)])
    return words


def _assign_speaker_labels(segments: List[Dict[str, Any]]) -> List[str]:
    """Deterministic SPEAKER_0 / SPEAKER_1 turns from pauses and questions.

    A real diarization pass is not available here, so this is deliberately a
    cheap heuristic: an explicit label always wins, otherwise the speaker flips
    on a question or on a short line after a real pause.
    """
    labels: List[str] = []
    current = 0
    previous_end: Optional[float] = None
    for index, segment in enumerate(segments):
        if not isinstance(segment, dict):
            labels.append("SPEAKER_0")
            continue
        explicit = segment.get("speaker")
        if isinstance(explicit, str) and explicit.strip():
            label = explicit.strip()[:32]
            labels.append(label)
            explicit_end = _first_float(segment, ("end",))
            if explicit_end is not None:
                previous_end = explicit_end
            continue

        text = str(segment.get("text") or "").strip()
        start = _first_float(segment, ("start",)) or 0.0
        end = _first_float(segment, ("end",))
        gap = (start - previous_end) if previous_end is not None else 0.0
        is_turn = index > 0 and (
            text.endswith("?")
            or bool(_QUESTION_RE.search(text))
            or (gap >= 1.2 and len(text.split()) <= 12)
        )
        if is_turn:
            current = 1 - current
        labels.append(f"SPEAKER_{current}")
        previous_end = end if end is not None else start
    return labels


def _count_speaker_turns(labels: List[str]) -> int:
    turns = 0
    for index in range(1, len(labels)):
        if labels[index] != labels[index - 1]:
            turns += 1
    return turns


def _build_chapter_outline(
    segments: List[Dict[str, Any]],
    duration: Any,
    video_meta: Optional[Dict[str, Any]] = None,
    block_seconds: float = CHAPTER_BLOCK_SECONDS,
) -> List[Dict[str, Any]]:
    """Chapter map for videos longer than an hour, so the middle gets read."""
    try:
        total = float(duration)
    except (TypeError, ValueError):
        return []
    if not math.isfinite(total) or total <= CHAPTER_OUTLINE_MIN_DURATION:
        return []
    if not block_seconds or block_seconds <= 0:
        block_seconds = CHAPTER_BLOCK_SECONDS

    chapters = (video_meta or {}).get("chapters") or []
    outline: List[Dict[str, Any]] = []
    for chapter in chapters:
        if not isinstance(chapter, dict):
            continue
        start = _first_float(chapter, ("start", "start_time"))
        if start is None:
            continue
        end = _first_float(chapter, ("end", "end_time"))
        title = str(chapter.get("title") or "").strip()
        outline.append({
            "start": round(start, 2),
            "end": round(end, 2) if end is not None else round(min(total, start + block_seconds), 2),
            "summary": title or f"Chapter at {start:.0f}s",
        })
    if outline:
        return outline[:MAX_CHAPTERS]

    blocks: Dict[int, List[str]] = {}
    for segment in segments:
        if not isinstance(segment, dict):
            continue
        start = _first_float(segment, ("start",))
        if start is None:
            continue
        text = str(segment.get("text") or "").strip()
        if not text:
            continue
        blocks.setdefault(int(start // block_seconds), []).append(text)

    for index in sorted(blocks):
        start = index * block_seconds
        summary = " ".join(" ".join(blocks[index]).split())[:240]
        outline.append({
            "start": round(start, 2),
            "end": round(min(total, start + block_seconds), 2),
            "summary": summary,
        })
    return outline[:MAX_CHAPTERS]


def _ffmpeg_rms_levels(media_path: str, window_seconds: float, timeout: float) -> List[Tuple[float, float]]:
    """Per-window RMS level in dB via fast raw 4kHz mono PCM streaming from ffmpeg.

    Decoding directly to s16le PCM and computing RMS per window in Python is
    5x-10x faster than ffmpeg's astats+ametadata text pipeline (a 1-hour podcast
    finishes in ~2-3s instead of timing out) and avoids ffmpeg metadata-format drift.
    """
    import array

    rate = max(1000, int(AUDIO_PEAK_SAMPLE_RATE))
    samples_per_window = max(1, int(rate * window_seconds))
    chunk_bytes = samples_per_window * 2  # 16-bit signed mono
    cmd = [
        "ffmpeg", "-hide_banner", "-nostdin", "-loglevel", "error",
        "-i", media_path,
        "-vn", "-ac", "1", "-ar", str(rate),
        "-f", "s16le", "pipe:1",
    ]
    proc = None
    levels: List[Tuple[float, float]] = []
    deadline = time.time() + max(1.0, float(timeout))
    try:
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
        )
        assert proc.stdout is not None
        window_idx = 0
        while True:
            if time.time() > deadline:
                proc.kill()
                break
            buf = proc.stdout.read(chunk_bytes)
            if not buf or len(buf) < 2:
                break
            usable = len(buf) - (len(buf) % 2)
            samples = array.array("h")
            samples.frombytes(buf[:usable])
            if not samples:
                break
            squares = sum(s * s for s in samples)
            rms = math.sqrt(squares / len(samples))
            if rms > 0:
                level = 20.0 * math.log10(rms / 32768.0)
                if math.isfinite(level):
                    levels.append((window_idx * window_seconds, level))
            window_idx += 1
        try:
            proc.wait(timeout=max(0.5, deadline - time.time()))
        except Exception:
            proc.kill()
    except Exception:
        if proc is not None:
            try:
                proc.kill()
            except Exception:
                pass
        return []
    return levels


def _wave_rms_levels(media_path: str, window_seconds: float) -> List[Tuple[float, float]]:
    """Fallback for plain WAV sources, using only the standard library."""
    try:
        import array
        import wave

        with wave.open(media_path, "rb") as handle:
            channels = handle.getnchannels() or 1
            width = handle.getsampwidth()
            rate = handle.getframerate() or 0
            if width != 2 or rate <= 0:
                return []
            frames_per_window = max(1, int(rate * window_seconds))
            levels: List[Tuple[float, float]] = []
            while True:
                chunk = handle.readframes(frames_per_window)
                if not chunk or len(chunk) < 2:
                    break
                samples = array.array("h")
                samples.frombytes(chunk[: len(chunk) - (len(chunk) % 2)])
                if not samples:
                    break
                squares = 0
                counted = 0
                for index in range(0, len(samples), channels):
                    value = samples[index]
                    squares += value * value
                    counted += 1
                if not counted:
                    break
                rms = math.sqrt(squares / counted)
                level = 20.0 * math.log10(rms / 32768.0) if rms > 0 else float("-inf")
                if math.isfinite(level):
                    levels.append((len(levels) * window_seconds, level))
            return levels
    except Exception:
        return []


def _extract_audio_peaks(
    media_path: Optional[str],
    max_peaks: int = AUDIO_PEAK_LIMIT,
    window_seconds: float = 1.0,
) -> List[Dict[str, Any]]:
    """Top RMS energy spikes, so the agent sees emphasis the text hides.

    Fail-open and time-boxed: an unreadable track, a missing ffmpeg or a
    timeout yields an empty list.
    """
    if not media_path or not os.path.isfile(media_path):
        return []
    if str(os.environ.get("AGENT_HOOK_AUDIO_PEAKS", "1")).strip().lower() in ("0", "false", "no"):
        return []
    try:
        timeout = float(os.environ.get("AGENT_HOOK_AUDIO_PEAKS_TIMEOUT", AUDIO_PEAKS_DEFAULT_TIMEOUT))
    except (TypeError, ValueError):
        timeout = AUDIO_PEAKS_DEFAULT_TIMEOUT

    levels = _ffmpeg_rms_levels(media_path, window_seconds, timeout)
    if not levels:
        levels = _wave_rms_levels(media_path, window_seconds)
    if not levels:
        return []

    ordered = sorted(level for _, level in levels)
    baseline = ordered[len(ordered) // 2]

    chosen: List[Tuple[float, float]] = []
    for at, level in sorted(levels, key=lambda item: item[1], reverse=True):
        if len(chosen) >= max_peaks:
            break
        delta = level - baseline
        if delta < 1.0:
            break
        if any(abs(at - seen) < AUDIO_PEAK_MIN_GAP for seen, _ in chosen):
            continue
        chosen.append((at, level))

    strongest = max((level for _, level in chosen), default=None)
    peaks: List[Dict[str, Any]] = []
    for at, level in chosen:
        delta = round(level - baseline, 2)
        if level == strongest or delta >= 12.0:
            kind = "climax_peak"
        elif delta >= 6.0:
            kind = "emphasis_spike"
        else:
            kind = "loud_moment"
        peaks.append({"t": round(at, 2), "db_delta": delta, "kind": kind})
    peaks.sort(key=lambda peak: peak["t"])
    return peaks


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
    video_path: Optional[str] = None,
    video_meta: Optional[Dict[str, Any]] = None,
) -> str:
    """Save transcript metadata for local AI agent or Colab HTTPS bridge inspection."""
    os.makedirs(output_dir, exist_ok=True)
    latest_path = _latest_hook_file()
    latest_dir = os.path.dirname(latest_path)
    if latest_dir:
        os.makedirs(latest_dir, exist_ok=True)

    job_id = os.path.basename(os.path.abspath(output_dir))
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

    # Whisper already knows the real language; the env value is only a fallback.
    transcript_language = ""
    if isinstance(transcript, dict):
        raw_language = transcript.get("language")
        if isinstance(raw_language, str) and raw_language.strip():
            transcript_language = raw_language.strip()
    detected_language = transcript_language or language

    raw_segments = transcript.get("segments") if isinstance(transcript, dict) else None
    if not isinstance(raw_segments, list):
        raw_segments = []
    clean_segments = [seg for seg in raw_segments if isinstance(seg, dict)]
    speaker_labels = _assign_speaker_labels(clean_segments)
    include_words = str(os.environ.get("AGENT_HOOK_INCLUDE_WORDS", "1")).strip().lower() not in (
        "0", "false", "no",
    )

    summary_segments = []
    for index, seg in enumerate(clean_segments):
        start = _first_float(seg, ("start",))
        end = _first_float(seg, ("end",))
        entry = {
            "start": round(start if start is not None else 0.0, 2),
            "end": round(end if end is not None else 0.0, 2),
            "text": (seg.get("text") or "").strip(),
            "speaker": speaker_labels[index] if index < len(speaker_labels) else "SPEAKER_0",
        }
        if include_words and seg.get("words"):
            compact = _compact_words(seg.get("words"))
            if compact:
                entry["w"] = compact
        summary_segments.append(entry)

    # Everything below is additive context; a failure only costs the context.
    try:
        normalized_meta = _normalize_video_meta(video_meta, output_dir)
    except Exception:
        normalized_meta = {}
    try:
        keyframes = _extract_speaker_keyframes(video_path, output_dir, duration)
    except Exception:
        keyframes = []
    try:
        audio_peaks = _extract_audio_peaks(video_path)
    except Exception:
        audio_peaks = []
    try:
        hypit_blueprint = _load_hypit_blueprint(output_dir)
    except Exception:
        hypit_blueprint = None
    try:
        chapter_outline = _build_chapter_outline(clean_segments, duration, normalized_meta)
    except Exception:
        chapter_outline = []
    try:
        job_settings = _collect_job_settings()
    except Exception:
        job_settings = {}
    try:
        runtime_capabilities = _collect_runtime_capabilities()
    except Exception:
        runtime_capabilities = {}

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
        "segments": summary_segments,
        # --- v2 context enrichment (additive, never breaks the old schema) ---
        "detected_language": detected_language,
        "video_meta": normalized_meta,
        "job_settings": job_settings,
        "runtime_capabilities": runtime_capabilities,
        "hypit_blueprint": hypit_blueprint,
        "speaker_keyframes": keyframes,
        "audio_peaks": audio_peaks,
        "chapter_outline": chapter_outline,
        "speaker_turns": _count_speaker_turns(speaker_labels),
    }

    try:
        with open(target_path, "w", encoding="utf-8") as f:
            json.dump(payload, f, indent=2, ensure_ascii=False)
    except (TypeError, ValueError) as exc:
        # A context value that cannot be serialized must never cost the
        # transcript: fall back to the legacy shape instead of failing the job.
        print(f"⚠️ [AGENT HOOK] Context enrichment not serializable ({exc}); writing the legacy payload.")
        for key in _ENRICHMENT_KEYS:
            payload.pop(key, None)
        for segment in payload.get("segments", []):
            segment.pop("w", None)
            segment.pop("speaker", None)
        with open(target_path, "w", encoding="utf-8") as f:
            json.dump(payload, f, indent=2, ensure_ascii=False)

    pointer = {
        "job_id": job_id,
        "video_title": video_title,
        "target_clips": target_clips,
        "min_seconds": min_seconds,
        "max_seconds": max_seconds,
        "topic_focus": topic_focus,
        "curation_focus": curation_focus,
        "language": language,
        "detected_language": detected_language,
        "speaker_keyframes": keyframes,
        "output_dir": os.path.abspath(output_dir),
        "transcript_file": os.path.abspath(target_path),
        "override_file": os.path.abspath(os.path.join(output_dir, "agent_clips_override.json")),
        "timestamp": time.time(),
    }
    try:
        with open(latest_path, "w", encoding="utf-8") as f:
            json.dump(pointer, f, indent=2)
    except Exception as e:
        print(f"⚠️ [AGENT HOOK] Could not write pointer: {e}")

    print(f"📡 [AGENT HOOK] Transcript ready for Agent review! Saved to: {target_path}", flush=True)
    if keyframes or audio_peaks or hypit_blueprint or chapter_outline:
        print(
            "🧭 [AGENT HOOK] Context: "
            f"lang={detected_language} keyframes={len(keyframes)} "
            f"audio_peaks={len(audio_peaks)} chapters={len(chapter_outline)} "
            f"hypit={'yes' if hypit_blueprint else 'no'}",
            flush=True,
        )
    return target_path


def write_transcript_ready(*args: Any, **kwargs: Any) -> str:
    """Plan-facing name for the transcript payload builder.

    ``publish_transcript_hook`` is the historical name every caller uses; this
    alias keeps the enrichment plan's ``write_transcript_ready(...)`` wording
    working against the same implementation.
    """
    return publish_transcript_hook(*args, **kwargs)


def claim_agent_review(
    output_dir: str,
    claimed_by: str = "antigravity",
    ttl_seconds: float = 180.0,
    mode: Optional[str] = None,
    quiet: bool = False,
) -> str:
    """Acquire or refresh a review lock signaling Antigravity is working on the transcript."""
    remote = _resolve_remote_for_job(output_dir, mode)
    if remote:
        try:
            _remote_request(
                "POST",
                f"{remote['remote_url']}/api/agent-hook/claim/{remote['job_id']}",
                token=remote.get("token", ""),
                json_body={"claimed_by": claimed_by, "ttl_seconds": ttl_seconds},
            )
            if not quiet:
                print(
                    f"🔒 [AGENT HOOK] Claimed remote Colab lock for {remote['job_id']} (TTL: {int(ttl_seconds)}s)",
                    flush=True,
                )
        except Exception as e:
            if not quiet:
                print(f"⚠️ [AGENT HOOK] Remote claim warning: {e}", flush=True)

    os.makedirs(output_dir, exist_ok=True)
    lock_path = os.path.join(output_dir, AGENT_LOCK_FILE)
    lock_data = {
        "claimed_by": claimed_by,
        "timestamp": time.time(),
        "expires_at": time.time() + ttl_seconds,
        "job_id": os.path.basename(os.path.abspath(output_dir)),
    }
    tmp_path = f"{lock_path}.tmp.{os.getpid()}.{int(time.time() * 1000)}"
    try:
        with open(tmp_path, "w", encoding="utf-8") as f:
            json.dump(lock_data, f, indent=2)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp_path, lock_path)
        if not quiet:
            print(f"🔒 [AGENT HOOK] Claimed review lock for {os.path.basename(output_dir)} (TTL: {int(ttl_seconds)}s)", flush=True)
    except Exception as e:
        if not quiet:
            print(f"⚠️ [AGENT HOOK] Failed to create review lock: {e}", flush=True)
        if os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except Exception:
                pass
    return lock_path


def renew_agent_review(
    output_dir: str,
    claimed_by: str = "antigravity",
    ttl_seconds: float = 180.0,
    mode: Optional[str] = None,
) -> Dict[str, Any]:
    """Refresh local and remote Colab review locks via heartbeat while Antigravity is active."""
    ov_path = os.path.join(output_dir, "agent_clips_override.json")
    if os.path.isfile(ov_path):
        try:
            with open(ov_path, "r", encoding="utf-8") as f:
                ov_data = json.load(f)
            if ov_data and isinstance(ov_data.get("shorts"), list) and len(ov_data["shorts"]) > 0:
                return {"alive": False, "reason": "local_override_exists"}
        except (OSError, json.JSONDecodeError):
            pass

    remote = _resolve_remote_for_job(output_dir, mode)
    if remote:
        payload = {"claimed_by": claimed_by, "ttl_seconds": ttl_seconds}
        hb_url = f"{remote['remote_url']}/api/agent-hook/heartbeat/{remote['job_id']}"
        try:
            res = _remote_request("POST", hb_url, token=remote.get("token", ""), json_body=payload, max_attempts=2)
        except FileNotFoundError:
            # Backward-compatible fallback for Colab instances predating /heartbeat/{job_id}.
            claim_url = f"{remote['remote_url']}/api/agent-hook/claim/{remote['job_id']}"
            res = _remote_request("POST", claim_url, token=remote.get("token", ""), json_body=payload, max_attempts=2)
        if res.get("already_overridden") or res.get("alive") is False:
            return {
                "alive": False,
                "reason": "remote_already_overridden",
                "override_source": res.get("override_source"),
            }

    claim_agent_review(output_dir, claimed_by=claimed_by, ttl_seconds=ttl_seconds, mode="local", quiet=True)
    return {"alive": True, "ttl_seconds": ttl_seconds}


def is_agent_review_active(output_dir: str) -> bool:
    """Check if an active, non-expired review lock exists."""
    lock_path = os.path.join(output_dir, AGENT_LOCK_FILE)
    if not os.path.exists(lock_path):
        return False
    try:
        with open(lock_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        expires_at = data.get("expires_at", 0)
        if time.time() < expires_at:
            return True
        try:
            os.remove(lock_path)
        except Exception:
            pass
        return False
    except Exception:
        return False


def release_agent_review(output_dir: str, mode: Optional[str] = None) -> bool:
    """Release review lock locally (and remotely if job originates from Colab)."""
    remote = _resolve_remote_for_job(output_dir, mode)
    remote_released = False
    if remote:
        try:
            res = _remote_request(
                "POST",
                f"{remote['remote_url']}/api/agent-hook/release/{remote['job_id']}",
                token=remote.get("token", ""),
            )
            remote_released = bool(res.get("released"))
        except Exception as e:
            print(f"⚠️ [AGENT HOOK] Remote release warning: {e}", flush=True)

    lock_path = os.path.join(output_dir, AGENT_LOCK_FILE)
    local_released = False
    if os.path.exists(lock_path):
        try:
            os.remove(lock_path)
            print(f"🔓 [AGENT HOOK] Released review lock for {os.path.basename(output_dir)}", flush=True)
            local_released = True
        except Exception as e:
            print(f"⚠️ [AGENT HOOK] Error releasing review lock: {e}", flush=True)
    return local_released or remote_released


def check_agent_override(output_dir: str, wait_secs: Optional[int] = None) -> Optional[Dict[str, Any]]:
    """Check if the local agent or fallback has injected an override clip selection."""
    override_path = os.path.join(output_dir, "agent_clips_override.json")

    if wait_secs is None:
        wait_secs = int(os.environ.get("AGENT_WAIT_SECONDS", "35"))

    if wait_secs > 0 and not os.path.exists(override_path):
        print(f"⏳ [AGENT HOOK] Waiting up to {wait_secs}s for Agent in chat or Watcher fallback...", flush=True)
        start_wait = time.time()
        last_log = start_wait
        while time.time() - start_wait < wait_secs:
            if os.path.exists(override_path):
                break
            time.sleep(1.0)
            if time.time() - last_log >= 15:
                elapsed = int(time.time() - start_wait)
                active_str = " (Agent review lock active)" if is_agent_review_active(output_dir) else ""
                print(f"⏳ [AGENT HOOK] Still waiting... ({elapsed}/{wait_secs}s){active_str}", flush=True)
                last_log = time.time()

    # The lock TTL bounds this wait: Groq fallback starts only after the agent submits or the lock expires.
    if is_agent_review_active(output_dir) and not os.path.exists(override_path):
        print("🔒 [AGENT HOOK] Antigravity Agent is reviewing. Holding Groq fallback until it submits or the lock expires...", flush=True)
        start_extra = time.time()
        last_log = start_extra
        while is_agent_review_active(output_dir) and not os.path.exists(override_path):
            time.sleep(1.0)
            if time.time() - last_log >= 15:
                print(f"🔒 [AGENT HOOK] Still reviewing... ({int(time.time() - start_extra)}s)", flush=True)
                last_log = time.time()

    if os.path.exists(override_path):
        for _ in range(3):
            try:
                with open(override_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                if data and "shorts" in data and len(data["shorts"]) > 0:
                    return data
            except Exception:
                time.sleep(0.1)

    return None


def submit_agent_clips(
    output_dir: str,
    clips: List[Dict[str, Any]],
    source: str = "local_agent_antigravity",
    mode: Optional[str] = None,
) -> str:
    """Inject clips into a running job (locally, and automatically over HTTPS if job came from Colab)."""
    os.makedirs(output_dir, exist_ok=True)
    target_path = os.path.join(output_dir, "agent_clips_override.json")

    # Preserve Antigravity curation against concurrent fallback overwrites.
    if os.path.exists(target_path) and source != "local_agent_antigravity":
        try:
            with open(target_path, "r", encoding="utf-8") as f:
                existing = json.load(f)
            if existing.get("source") == "local_agent_antigravity" and len(existing.get("shorts", [])) > 0:
                print(f"🛡️ [AGENT HOOK] Override already claimed by Antigravity Agent. Rejecting '{source}' overwrite.", flush=True)
                release_agent_review(output_dir, mode="local")
                return target_path
        except Exception:
            pass

    sanitized_clips = []
    try:
        from engine.hooks import _repair_mojibake
    except Exception:
        def _repair_mojibake(t):
            return t

    for c in clips:
        clip_copy = dict(c)
        if clip_copy.get("viral_hook_text"):
            clip_copy["viral_hook_text"] = _repair_mojibake(str(clip_copy["viral_hook_text"]))
        if clip_copy.get("title"):
            clip_copy["title"] = _repair_mojibake(str(clip_copy["title"]))
        if not clip_copy.get("viral_hook_text"):
            try:
                import services.marketing_campaign as marketing_campaign

                captions = marketing_campaign.generate_platform_captions_llm(
                    title=clip_copy.get("title", ""),
                    hook=clip_copy.get("hook", ""),
                    transcript_text=clip_copy.get("hook", ""),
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

        raw_cues = clip_copy.pop("motion_cues", None)
        if raw_cues:
            try:
                clip_duration = float(clip_copy.get("end")) - float(clip_copy.get("start"))
            except (TypeError, ValueError):
                clip_duration = None
            cues = sanitize_motion_cues(raw_cues, clip_duration)
            if cues:
                clip_copy["motion_cues"] = cues
                print(f"🎬 [AGENT HOOK] Attached {len(cues)} motion cue(s) to clip.", flush=True)
            else:
                print(
                    "⚠️ [AGENT HOOK] All submitted motion_cues were rejected by sanitizer — check template/data schema!",
                    flush=True,
                )

        sanitized_clips.append(clip_copy)

    # Push to Colab backend first when this job originated from a remote Colab session
    remote = _resolve_remote_for_job(output_dir, mode)
    if remote:
        remote_endpoint = f"{remote['remote_url']}/api/agent-hook/submit/{remote['job_id']}"
        _remote_request(
            "POST",
            remote_endpoint,
            token=remote.get("token", ""),
            json_body={"clips": sanitized_clips, "source": source},
        )
        print(
            f"☁️ [AGENT HOOK] Submitted {len(sanitized_clips)} clip(s) to Colab ({remote['job_id']})",
            flush=True,
        )

    payload = {
        "source": source,
        "created_at": time.time(),
        "shorts": sanitized_clips,
    }

    tmp_target = f"{target_path}.tmp.{os.getpid()}.{int(time.time() * 1000)}"
    try:
        with open(tmp_target, "w", encoding="utf-8") as f:
            json.dump(payload, f, indent=2, ensure_ascii=False)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp_target, target_path)
    except Exception as e:
        print(f"⚠️ [AGENT HOOK] Atomic write failed, fallback to direct open: {e}", flush=True)
        with open(target_path, "w", encoding="utf-8") as f:
            json.dump(payload, f, indent=2, ensure_ascii=False)
        if os.path.exists(tmp_target):
            try:
                os.remove(tmp_target)
            except Exception:
                pass

    release_agent_review(output_dir, mode="local")

    print(f"✅ [AGENT HOOK] Injected {len(sanitized_clips)} clip(s) [source: {source}] to: {target_path}")
    return target_path


def _load_local_latest_hook_info() -> Optional[Dict[str, Any]]:
    latest_path = _latest_hook_file()
    if not os.path.exists(latest_path):
        return None
    try:
        with open(latest_path, "r", encoding="utf-8") as f:
            info = json.load(f)
        tr_file = info.get("transcript_file", "")
        if tr_file and os.path.exists(tr_file):
            with open(tr_file, "r", encoding="utf-8") as tf:
                info["transcript_data"] = json.load(tf)
        return info
    except Exception as e:
        print(f"⚠️ [AGENT HOOK] Error loading latest hook info: {e}")
        return None


def get_latest_hook_info(mode: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """Fetch the most recent transcript ready for review (auto-switches between Colab and local)."""
    target = resolve_hook_target(mode=mode)
    if target["mode"] == "remote" and target.get("url"):
        try:
            data = _remote_request(
                "GET",
                f"{target['url']}/api/agent-hook/latest",
                token=target.get("token", ""),
                max_attempts=2,
            )
            data["mode"] = "remote"
            data["remote_url"] = target["url"]
            return data
        except FileNotFoundError:
            return None
        except Exception as e:
            if (mode or os.environ.get("AGENT_HOOK_MODE") or "auto").strip().lower() == "remote":
                print(f"⚠️ [AGENT HOOK] Remote fetch failed: {e}")
                return None
            print(f"⚠️ [AGENT HOOK] Colab unreachable ({e}), falling back to local hook info")

    return _load_local_latest_hook_info()
