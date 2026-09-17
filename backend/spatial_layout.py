"""Spatial caption placement engine.

Calculates optimal caption zones (left of subject, right of subject, shoulder,
behind subject, or standard bottom) based on subject framing and bounding boxes.
"""

import os
import json
import httpx
from typing import Dict, List, Optional, Tuple, Any, Union


def calculate_spatial_position(
    bbox: Optional[Dict[str, float]],
    canvas_width: int = 1080,
    canvas_height: int = 1920,
    preferred_zone: Optional[str] = None
) -> Dict[str, Any]:
    """Calculate (x, y, zone, alignment) for captions given subject bounding box.

    bbox format (normalized 0.0 - 1.0):
      {"xmin": float, "ymin": float, "width": float, "height": float}
    """
    if preferred_zone == "behind_subject":
        # Centered behind subject's upper chest / neck level with giant font
        return {
            "zone": "behind_subject",
            "center_x": canvas_width // 2,
            "center_y": int(canvas_height * 0.38),
            "max_width": int(canvas_width * 0.90),
            "alignment": "center",
            "is_depth": True
        }

    if not bbox:
        # Default fallback to bottom safe zone
        return {
            "zone": "bottom",
            "center_x": canvas_width // 2,
            "center_y": int(canvas_height * 0.73),
            "max_width": int(canvas_width * 0.80),
            "alignment": "bottom",
            "is_depth": False
        }

    center_x = bbox.get("xmin", 0.3) + bbox.get("width", 0.4) / 2.0
    box_height = bbox.get("height", 0.35)

    if preferred_zone in ("left", "spatial_left") or (preferred_zone is None and center_x > 0.52):
        # Subject is on right side -> captions in the open left zone
        return {
            "zone": "left",
            "center_x": int(canvas_width * 0.28),
            "center_y": int(canvas_height * 0.40),
            "max_width": int(canvas_width * 0.42),
            "alignment": "left",
            "is_depth": False
        }

    if preferred_zone in ("right", "spatial_right") or (preferred_zone is None and center_x < 0.48):
        # Subject is on left side -> captions in the open right zone
        return {
            "zone": "right",
            "center_x": int(canvas_width * 0.72),
            "center_y": int(canvas_height * 0.40),
            "max_width": int(canvas_width * 0.42),
            "alignment": "right",
            "is_depth": False
        }

    # Subject is centered
    if box_height > 0.40:
        # Close-up headshot -> place over left shoulder or right shoulder
        return {
            "zone": "shoulder",
            "center_x": int(canvas_width * 0.26),
            "center_y": int(canvas_height * 0.34),
            "max_width": int(canvas_width * 0.38),
            "alignment": "shoulder",
            "is_depth": False
        }

    # Standard medium shot centered -> bottom safe zone
    return {
        "zone": "bottom",
        "center_x": canvas_width // 2,
        "center_y": int(canvas_height * 0.73),
        "max_width": int(canvas_width * 0.80),
        "alignment": "bottom",
        "is_depth": False
    }


def _sanitize_punchlines(punchlines: List[Dict[str, Any]], duration: float) -> List[Dict[str, Any]]:
    valid = []
    min_start = 3.5
    last_end = min_start

    for p in punchlines:
        try:
            start = round(float(p.get("start", 0.0)), 2)
            end = round(float(p.get("end", 0.0)), 2)
            zone = str(p.get("zone", "left")).lower()
            if zone not in ("left", "right"):
                zone = "left" if len(valid) % 2 == 0 else "right"
            phrase = str(p.get("key_phrase", "")).strip()
        except (ValueError, TypeError):
            continue

        if start < min_start:
            start = min_start
        if end <= start:
            end = min(duration, start + 3.0)

        # Enforce minimum duration 2.0s, max 4.5s
        if end - start < 2.0:
            end = min(duration, start + 2.5)
        elif end - start > 5.0:
            end = start + 4.5

        if start >= duration or start < last_end + 2.0:
            # Enforce at least 2.0s buffer between consecutive side pans
            continue

        valid.append({
            "start": start,
            "end": end,
            "zone": zone,
            "key_phrase": phrase
        })
        last_end = end

    return valid


def detect_ai_punchlines(
    transcript: Optional[Union[Dict[str, Any], List[Dict[str, Any]]]],
    clip_start: float = 0.0,
    clip_end: Optional[float] = None,
    duration: Optional[float] = None,
    timeout_sec: float = 6.0
) -> List[Dict[str, Any]]:
    """Use AI/LLM to detect semantic punchline and emphasis moments for dynamic negative space.
    
    Returns a list of dicts: [{'start': float, 'end': float, 'zone': 'left' | 'right', 'key_phrase': str}]
    """
    if not transcript:
        return []

    # Extract segments
    segments = []
    if isinstance(transcript, dict):
        segments = transcript.get("segments", [])
    elif isinstance(transcript, list):
        segments = transcript

    if not segments:
        return []

    clip_dur = duration or ((clip_end - clip_start) if clip_end else 60.0)

    # Format transcript lines within clip range
    transcript_lines = []
    for s in segments:
        try:
            s_start = float(s.get("start", 0.0))
            s_end = float(s.get("end", 0.0))
            text = (s.get("text") or "").strip()
        except (ValueError, TypeError):
            continue

        if not text:
            continue

        # Convert to relative time within clip
        rel_start = s_start - clip_start
        rel_end = s_end - clip_start

        if rel_end < 0.0 or rel_start > clip_dur:
            continue

        rel_start = max(0.0, rel_start)
        rel_end = min(clip_dur, rel_end)
        transcript_lines.append(f"[{rel_start:.1f}s - {rel_end:.1f}s]: {text}")

    if not transcript_lines:
        return []

    transcript_text = "\n".join(transcript_lines[:60])

    prompt = (
        "You are an elite video editor AI. Given this clip transcript with timestamps, select 2 to 5 HIGH IMPACT punchline / key insight moments where the camera should dynamically pan to the side, highlighting the subtitle.\n"
        "Rules:\n"
        "- Do NOT select in the first 3.5 seconds (that is reserved for the opening hook).\n"
        "- Each punchline duration must be between 2.5 and 4.5 seconds.\n"
        "- Alternate zones between 'left' and 'right'.\n"
        "- Return ONLY a JSON object with key 'punchlines' containing a list of objects:\n"
        "  {\"start\": <float>, \"end\": <float>, \"key_phrase\": <string>, \"zone\": \"left\" | \"right\"}\n\n"
        f"Transcript:\n{transcript_text}"
    )

    # 1. Try Groq if configured
    groq_key = os.environ.get("GROQ_API_KEY")
    if groq_key:
        try:
            groq_model = os.environ.get("GROQ_LLM_MODEL") or "qwen/qwen3.8-27b"
            with httpx.Client(timeout=timeout_sec) as client:
                resp = client.post(
                    "https://api.groq.com/openai/v1/chat/completions",
                    headers={"Authorization": f"Bearer {groq_key}", "Content-Type": "application/json"},
                    json={
                        "model": groq_model,
                        "response_format": {"type": "json_object"},
                        "messages": [{"role": "user", "content": prompt}],
                        "temperature": 0.2
                    }
                )
                if resp.status_code == 200:
                    data = resp.json()
                    content = data.get("choices", [{}])[0].get("message", {}).get("content", "")
                    parsed = json.loads(content)
                    raw_punchlines = parsed.get("punchlines", [])
                    res = _sanitize_punchlines(raw_punchlines, clip_dur)
                    if res:
                        print(f"   [AI-Punchline] Detected {len(res)} semantic punchline moment(s) via Groq")
                        return res
        except Exception as e:
            print(f"   [AI-Punchline] Groq notice: {e}")

    # 2. Try OpenAI-compatible gateway / LLM_BASE_URL if configured
    openai_base = (os.environ.get("OPENAI_BASE_URL") or os.environ.get("LLM_BASE_URL") or "").rstrip("/")
    openai_key = os.environ.get("OPENAI_API_KEY") or os.environ.get("LLM_API_KEY")
    if openai_base and openai_key:
        try:
            model = os.environ.get("LLM_MODEL") or "gpt-4o-mini"
            endpoint = f"{openai_base}/chat/completions"
            with httpx.Client(timeout=timeout_sec) as client:
                resp = client.post(
                    endpoint,
                    headers={"Authorization": f"Bearer {openai_key}", "Content-Type": "application/json"},
                    json={
                        "model": model,
                        "response_format": {"type": "json_object"},
                        "messages": [{"role": "user", "content": prompt}],
                        "temperature": 0.2
                    }
                )
                if resp.status_code == 200:
                    data = resp.json()
                    content = data.get("choices", [{}])[0].get("message", {}).get("content", "")
                    parsed = json.loads(content)
                    raw_punchlines = parsed.get("punchlines", [])
                    res = _sanitize_punchlines(raw_punchlines, clip_dur)
                    if res:
                        print(f"   [AI-Punchline] Detected {len(res)} semantic punchline moment(s) via LLM Gateway")
                        return res
        except Exception as e:
            print(f"   [AI-Punchline] LLM gateway notice: {e}")

    return []


def compute_clip_spatial_zones(
    duration: float,
    detections: Optional[List[Dict[str, Any]]] = None,
    mode: str = "spatial",
    transcript: Optional[Union[Dict[str, Any], List[Dict[str, Any]]]] = None,
    clip_start: float = 0.0,
    clip_end: Optional[float] = None
) -> List[Dict[str, Any]]:
    """Generate spatial zone intervals for a clip.

    modes:
      - 'bottom': standard baseline
      - 'spatial': switches between left, right, shoulder, and bottom
      - 'behind_subject': giant text behind subject on hero segments
      - 'hybrid' / 'dynamic': opening behind-subject hook + AI semantic punchlines + rhythmic filler
    """
    if mode == "bottom":
        return [{"start": 0.0, "end": duration, "zone": "bottom"}]

    if mode == "behind_subject":
        # First 4-5 seconds (hook) and strong punchlines use behind_subject,
        # rest alternates with spatial or bottom
        ranges = []
        hook_end = min(duration, 4.5)
        ranges.append({"start": 0.0, "end": hook_end, "zone": "behind_subject"})
        if duration > hook_end:
            ranges.append({"start": hook_end, "end": duration, "zone": "spatial"})
        return ranges

    if mode in ("hybrid", "all_in_one", "dynamic"):
        ranges = []
        hook_end = min(duration, 3.5)
        # 1. Opening hook: Behind Subject
        ranges.append({"start": 0.0, "end": hook_end, "zone": "behind_subject"})
        if duration <= hook_end:
            return ranges

        # 2. Query AI for semantic punchlines across transcript
        ai_punches = detect_ai_punchlines(transcript, clip_start, clip_end, duration)

        scheduled_side_zones = []
        for p in ai_punches:
            scheduled_side_zones.append({
                "start": p["start"],
                "end": p["end"],
                "zone": p["zone"],
                "source": "ai"
            })

        # 3. Rhythmic Scheduler: Fill gaps >= 8.0s so video doesn't remain static
        filled_side_zones = []
        cursor = hook_end
        zone_toggle = "left" if not scheduled_side_zones or scheduled_side_zones[0]["zone"] == "right" else "right"

        for p in scheduled_side_zones:
            gap = p["start"] - cursor
            if gap >= 8.0:
                r_start = round(cursor + (gap - 3.0) / 2.0, 2)
                r_end = round(r_start + 3.0, 2)
                filled_side_zones.append({
                    "start": r_start,
                    "end": r_end,
                    "zone": zone_toggle,
                    "source": "rhythmic"
                })
                zone_toggle = "right" if zone_toggle == "left" else "left"
            filled_side_zones.append(p)
            cursor = p["end"]
            zone_toggle = "right" if p["zone"] == "left" else "left"

        gap = duration - cursor
        if gap >= 8.0:
            r_start = round(cursor + (gap - 3.0) / 2.0, 2)
            r_end = round(min(duration, r_start + 3.0), 2)
            if r_end > r_start + 1.5:
                filled_side_zones.append({
                    "start": r_start,
                    "end": r_end,
                    "zone": zone_toggle,
                    "source": "rhythmic"
                })

        # Ensure at least one side zone if duration is sufficient
        if not filled_side_zones and duration > hook_end + 3.0:
            init_end = min(duration, hook_end + 4.0)
            filled_side_zones.append({"start": hook_end, "end": init_end, "zone": "left", "source": "default"})

        # 4. Construct contiguous timeline with "bottom" filling the gaps
        current_time = hook_end
        for sz in sorted(filled_side_zones, key=lambda x: x["start"]):
            s_start = sz["start"]
            s_end = sz["end"]
            s_zone = sz["zone"]

            if s_start > current_time:
                ranges.append({"start": round(current_time, 2), "end": round(s_start, 2), "zone": "bottom"})
            ranges.append({"start": round(s_start, 2), "end": round(s_end, 2), "zone": s_zone})
            current_time = s_end

        if current_time < duration:
            ranges.append({"start": round(current_time, 2), "end": round(duration, 2), "zone": "bottom"})

        return ranges

    if not detections:
        # Default rhythmic spatial distribution: alternates left, right, shoulder, bottom
        ranges = []
        step = 3.0
        zones_cycle = ["left", "right", "shoulder", "bottom"]
        t = 0.0
        idx = 0
        while t < duration:
            end = min(duration, t + step)
            ranges.append({"start": round(t, 2), "end": round(end, 2), "zone": zones_cycle[idx % len(zones_cycle)]})
            t = end
            idx += 1
        return ranges

    # Mode is 'spatial' - sample intervals every 2-3 seconds
    ranges = []
    step = 2.5
    t = 0.0
    while t < duration:
        end = min(duration, t + step)
        # Find detection in this window
        det = next((d for d in detections if t <= d.get("time", 0.0) <= end), None)
        bbox = det.get("bbox") if det else None
        pos = calculate_spatial_position(bbox)
        ranges.append({"start": round(t, 2), "end": round(end, 2), "zone": pos["zone"]})
        t = end

    return ranges


def _smoothstep(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return t * t * (3.0 - 2.0 * t)


def build_camera_pan_commands(
    spatial_ranges: List[Dict[str, Any]],
    duration: float,
    fps: float = 30.0,
    width: int = 1080,
    height: int = 1920,
    zoom_peak: float = 1.25,
    target_name: str = "crop@c"
) -> Tuple[str, str]:
    """Generate sendcmd command script content and initial crop parameters.

    Dynamically reframes the camera when side captions appear:
    - Side right caption -> Shift speaker to LEFT (crops right, opening right space)
    - Side left caption -> Shift speaker to RIGHT (crops left, opening left space)
    - Smooth cubic bezier / smoothstep transitions in and out
    """
    total_frames = max(1, int(round(duration * fps)))
    boxes = []

    # Identify side zones requiring camera reframing
    active_side_zones = []
    for r in (spatial_ranges or []):
        zone = r.get("zone", "")
        if zone in ("left", "spatial_left", "shoulder"):
            active_side_zones.append((float(r["start"]), float(r["end"]), "left"))
        elif zone in ("right", "spatial_right", "side"):
            active_side_zones.append((float(r["start"]), float(r["end"]), "right"))

    if not active_side_zones:
        return "", f"w={width}:h={height}:x=0:y=0"

    rise_s = 0.35
    fall_s = 0.40

    for f in range(total_frames):
        t = f / fps
        u_max = 0.0
        active_dir = None
        for s_start, s_end, s_dir in active_side_zones:
            if t < s_start - rise_s or t > s_end + fall_s:
                continue
            if t < s_start:
                u = _smoothstep((t - (s_start - rise_s)) / rise_s)
            elif t <= s_end:
                u = 1.0
            else:
                u = 1.0 - _smoothstep((t - s_end) / fall_s)

            if u > u_max:
                u_max = u
                active_dir = s_dir

        if u_max <= 0.001 or active_dir is None:
            boxes.append((width, height, 0, 0))
            continue

        z = 1.0 + (zoom_peak - 1.0) * u_max
        cur_w = int(width / z)
        cur_h = int(height / z)
        cur_w -= cur_w % 2
        cur_h -= cur_h % 2
        cur_w = max(2, min(width, cur_w))
        cur_h = max(2, min(height, cur_h))

        max_x = width - cur_w
        # Subtitle on LEFT -> speaker shifts to RIGHT (crop left, x=0)
        # Subtitle on RIGHT -> speaker shifts to LEFT (crop right, x=max_x)
        target_x = 0 if active_dir == "left" else max_x

        rest_x = max_x // 2
        cur_x = int(round(rest_x + (target_x - rest_x) * u_max))
        cur_y = int(round((height - cur_h) * 0.38))
        cur_x = max(0, min(width - cur_w, cur_x))
        cur_y = max(0, min(height - cur_h, cur_y))
        cur_x -= cur_x % 2
        cur_y -= cur_y % 2

        boxes.append((cur_w, cur_h, cur_x, cur_y))

    # Deduplicate into sendcmd lines
    lines = []
    prev = None
    for i, box in enumerate(boxes):
        if box == prev:
            continue
        t_cur = i / fps
        w, h, x, y = box
        pw, ph, px, py = prev if prev else (None, None, None, None)
        if w != pw:
            lines.append(f"{t_cur:.4f} {target_name} w {w};")
        if h != ph:
            lines.append(f"{t_cur:.4f} {target_name} h {h};")
        if x != px:
            lines.append(f"{t_cur:.4f} {target_name} x {x};")
        if y != py:
            lines.append(f"{t_cur:.4f} {target_name} y {y};")
        prev = box

    first_box = boxes[0] if boxes else (width, height, 0, 0)
    init_str = f"w={first_box[0]}:h={first_box[1]}:x={first_box[2]}:y={first_box[3]}"
    return "\n".join(lines), init_str

