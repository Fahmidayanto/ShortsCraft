"""One deterministic caption layout for the editor preview and ASS export."""
from functools import lru_cache
import json
import os
from pathlib import Path
import subprocess

from PIL import ImageFont

from services.phrase_story import build_story_plan
from engine.subtitles import (_ass_time, _escape_ass_text, _hex_to_ass_inline_color,
                       _sanitize_font_name, _clamp_number)


_MEASURE_SIZE = 256
_WINDOWS_BOLD_FONTS = {
    "arial": "arialbd.ttf",
    "verdana": "verdanab.ttf",
    "helvetica": "arialbd.ttf",
    "georgia": "georgiab.ttf",
    "courier new": "courbd.ttf",
    "impact": "impact.ttf",
    "poppins": "arialbd.ttf",
    "anton": "impact.ttf",
}


@lru_cache(maxsize=16)
def _measurement_font(font_name):
    """Load the bold face that libass uses, with portable local fallbacks."""
    safe_name = _sanitize_font_name(font_name)
    bundled = Path(__file__).resolve().parent / "fonts" / "Anton-Regular.ttf"
    if safe_name.casefold() == "impact" and bundled.is_file():
        return ImageFont.truetype(bundled, _MEASURE_SIZE)

    if os.name == "nt":
        filename = _WINDOWS_BOLD_FONTS.get(safe_name.casefold())
        windows_dir = os.environ.get("WINDIR")
        candidate = Path(windows_dir) / "Fonts" / filename if windows_dir and filename else None
        if candidate and candidate.is_file():
            return ImageFont.truetype(candidate, _MEASURE_SIZE)
    else:
        try:
            result = subprocess.run(
                ["fc-match", "-f", "%{file}", f"{safe_name}:style=Bold"],
                capture_output=True, text=True, check=True, timeout=3)
            candidate = Path(result.stdout.strip())
            if candidate.is_file():
                return ImageFont.truetype(candidate, _MEASURE_SIZE)
        except (OSError, subprocess.SubprocessError):
            pass

    return ImageFont.load_default(size=_MEASURE_SIZE)


def _glyph_width(text, font_name, font_size):
    return max(1, _measurement_font(font_name).getlength(text) * font_size / _MEASURE_SIZE)


def _cinematic_word_width(text_str, style, size, font_name):
    base_w = _glyph_width(text_str, font_name, size)
    if style == "script":
        return base_w * 1.60
    elif style == "spaced":
        return base_w * 1.25 + len(text_str) * size * 0.22
    else:
        return base_w * 1.35


def video_canvas(video_path):
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
         "stream=width,height", "-of", "json", video_path],
        capture_output=True, text=True, check=True, timeout=30)
    stream = json.loads(result.stdout)["streams"][0]
    return int(stream["width"]), int(stream["height"])


def _extract_clip_index(video_path: str) -> int:
    import re
    match = re.search(r"clip_(\d+)", os.path.basename(video_path))
    if match:
        try:
            return max(0, int(match.group(1)) - 1)
        except (ValueError, TypeError):
            pass
    return 0


def _format_remotion_hook(hook_config, video_path=None, height=1920):
    """Normalize hook_config for Remotion HookOverlay component."""
    if not hook_config:
        return None

    try:
        from engine.hooks import detect_head_safe_boundary
    except ImportError:
        detect_head_safe_boundary = None

    if isinstance(hook_config, str):
        text = hook_config.strip()
        if not text:
            return None
        top_pct = 7.0
        if video_path and detect_head_safe_boundary:
            min_head_y = detect_head_safe_boundary(video_path, height=height)
            if min_head_y is not None:
                top_pct = max(4.0, min(8.0, ((min_head_y - 140) / height) * 100.0))
        return {
            "text": text,
            "position": "top",
            "size": "M",
            "entranceAnimation": "spring",
            "displayDurationSec": 5.0,
            "style": "classic",
            "topPercent": round(top_pct, 1),
        }
    if isinstance(hook_config, dict):
        text = hook_config.get("text") or hook_config.get("viral_hook_text") or hook_config.get("title") or ""
        text = str(text).strip()
        if not text:
            return None

        pos = hook_config.get("position", "top")
        if pos not in ("top", "center", "bottom"):
            pos = "top"

        size = hook_config.get("size", "M")
        if size not in ("S", "M", "L"):
            size = "M"

        anim = hook_config.get("entranceAnimation") or hook_config.get("animation") or "spring"
        if anim not in ("spring", "fade", "slide-up", "none"):
            anim = "spring"

        dur = hook_config.get("displayDurationSec") or hook_config.get("duration_seconds") or 5.0
        try:
            dur = float(dur)
            if dur <= 0:
                dur = 5.0
        except (ValueError, TypeError):
            dur = 5.0

        style = hook_config.get("style", "classic")
        if style not in ("classic", "dark", "yellow", "red", "outline", "outline_yellow"):
            style = "classic"

        res = {
            "text": text,
            "position": pos,
            "size": size,
            "entranceAnimation": anim,
            "displayDurationSec": dur,
            "style": style,
        }

        if pos == "top":
            if hook_config.get("topPercent") is not None:
                try:
                    res["topPercent"] = round(float(hook_config["topPercent"]), 1)
                except (ValueError, TypeError):
                    res["topPercent"] = 7.0
            elif video_path and detect_head_safe_boundary:
                min_head_y = detect_head_safe_boundary(video_path, height=height)
                if min_head_y is not None:
                    calc_top = max(4.0, min(8.0, ((min_head_y - 140) / height) * 100.0))
                    res["topPercent"] = round(calc_top, 1)
                else:
                    res["topPercent"] = 7.0
            else:
                res["topPercent"] = 7.0

        return res
    return None


def _apply_motion_cues(payload, motion_cues):
    """Attach the clip's motion cues to the render payload.

    MOTION_GRAPHICS=0 keeps the render path free of motion cue work, so the
    render service never opens Chromium for clips that do not need cues.
    """
    if not motion_cues:
        return payload
    if os.environ.get("MOTION_GRAPHICS", "1").strip() in ("0", "false", "no"):
        return payload
    payload.setdefault("props", {})["motionCues"] = motion_cues
    return payload


def render_multi_style(video_path, plan, output_path, timeout=1800, hook_config=None, motion_cues=None):
    """Render the richer multi-style plan through the existing Remotion service."""
    from urllib.parse import quote
    from urllib.request import Request, urlopen
    import time

    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
         "stream=width,height,avg_frame_rate,duration", "-of", "json", video_path],
        capture_output=True, text=True, check=True, timeout=30)
    stream = json.loads(probe.stdout)["streams"][0]
    rate_num, rate_den = map(int, stream["avg_frame_rate"].split("/"))
    fps = rate_num / rate_den
    duration = float(stream.get("duration") or 0)
    if duration <= 0:
        duration_probe = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration",
             "-of", "default=nw=1:nk=1", video_path],
            capture_output=True, text=True, check=True, timeout=30)
        duration = float(duration_probe.stdout.strip())

    service = os.environ.get(
        "RENDER_SERVICE_URL",
        "http://renderer:3100" if os.path.exists("/.dockerenv") else "http://127.0.0.1:3100",
    ).rstrip("/")
    job_id = os.path.basename(os.path.dirname(video_path))
    video_url = f"{service}/output/{quote(job_id)}/{quote(os.path.basename(video_path))}"
    payload = {
        "jobId": job_id,
        "clipIndex": _extract_clip_index(video_path),
        "concurrency": os.environ.get("REMOTION_CONCURRENCY", "100%"),
        "props": {
            "videoUrl": video_url,
            "durationInFrames": max(1, round(duration * fps)),
            "fps": fps,
            "width": int(stream["width"]),
            "height": int(stream["height"]),
            "subtitles": {
                "dynamicPlan": plan,
                "captions": [],
                "position": "bottom",
                "style": {
                    "fontFamily": plan["fontFamily"], "fontSize": 46,
                    "fontColor": "#FFFFFF", "highlightColor": "#82FF00",
                    "borderColor": "#000000", "borderWidth": 4,
                    "bgColor": "#000000", "bgOpacity": 0, "animation": "pop",
                },
            },
            "hook": _format_remotion_hook(hook_config, video_path=video_path, height=int(stream["height"])),
            "effects": None,
        },
    }
    payload = _apply_motion_cues(payload, motion_cues)
    request = Request(f"{service}/render", data=json.dumps(payload).encode(),
                      headers={"Content-Type": "application/json"}, method="POST")
    with urlopen(request, timeout=30) as response:
        render_id = json.load(response)["renderId"]

    clip_idx = _extract_clip_index(video_path)
    deadline = time.monotonic() + timeout
    last_reported_pct = -1
    while time.monotonic() < deadline:
        with urlopen(f"{service}/render/{quote(render_id)}", timeout=30) as response:
            status = json.load(response)
        pct = status.get("progress")
        if pct is not None and pct > last_reported_pct and (pct - last_reported_pct >= 10 or pct == 100):
            print(f"   ⏳ Remotion clip {clip_idx + 1} progress: {pct}%", flush=True)
            last_reported_pct = pct
        if status["status"] == "done":
            out_url = status.get("outputUrl") or ""
            if os.path.isabs(out_url) and os.path.exists(out_url):
                rendered = out_url
            else:
                rendered = os.path.join(os.path.dirname(output_path),
                                        os.path.basename(out_url))
            if os.path.exists(rendered):
                os.replace(rendered, output_path)
                return True
            raise FileNotFoundError(f"Remotion rendered video not found at {rendered}")
        if status["status"] == "error":
            raise RuntimeError(status.get("error") or "Remotion render failed")
        time.sleep(.5)
    raise TimeoutError("Remotion render timed out")


def _evaluate_body_collision(cap, mid_sec, width, height, proposed_side, alignment="bottom", is_multi_style=False, phrase_end=None, vertical_slot="auto"):
    """Dynamically detects face (MediaPipe) and full body (YOLO) boundaries to find collision-free caption placement."""
    if cap is None:
        return (proposed_side, None, None, None)

    try:
        import cv2

        sample_times = [mid_sec]
        if phrase_end is not None and phrase_end > mid_sec:
            t2 = min(mid_sec + 0.35, mid_sec + (phrase_end - mid_sec) * 0.7)
            if t2 - mid_sec >= 0.05:
                sample_times.append(t2)

        detections = []
        for st in sample_times:
            cap.set(cv2.CAP_PROP_POS_MSEC, max(0, st * 1000))
            ret, frame = cap.read()
            if not ret or frame is None:
                continue

            try:
                import main as _m
                faces = _m.detect_face_candidates(frame)
            except Exception:
                faces = []

            try:
                import main as _m
                body_box = _m.detect_full_person_yolo(frame)
            except Exception:
                body_box = None

            if faces or body_box:
                detections.append((frame.shape, faces, body_box))

        if not detections:
            return (proposed_side, None, None, None)

        all_head_left = []
        all_head_right = []
        all_head_center_x = []
        all_head_center_y = []
        all_chin_y = []
        all_body_bottom = []

        for shape, faces, body_box in detections:
            h, w, _ = shape
            sx = float(width) / float(w)
            sy = float(height) / float(h)

            # Scale detection coordinates
            if faces:
                best_face = max(faces, key=lambda f: f.get('score', 0))
                fx, fy, fw, fh = best_face['box']
                fx, fy, fw, fh = fx * sx, fy * sy, fw * sx, fh * sy
            elif body_box:
                bx, by, bw, bh = [coord * (sx if i % 2 == 0 else sy) for i, coord in enumerate(body_box)]
                fw = bw * 0.55
                fh = bh * 0.28
                fx = bx + (bw - fw) / 2.0
                fy = by
            else:
                continue

            if body_box:
                bx, by, bw, bh = [coord * (sx if i % 2 == 0 else sy) for i, coord in enumerate(body_box)]
                bb = by + bh
            else:
                bb = fy + fh * 3.5

            all_head_left.append(fx)
            all_head_right.append(fx + fw)
            all_head_center_x.append(fx + fw / 2.0)
            all_head_center_y.append(fy + fh / 2.0)
            all_chin_y.append(fy + fh)
            all_body_bottom.append(bb)

        if not all_head_left:
            return (proposed_side, None, None, None)

        head_left = min(all_head_left)
        head_right = max(all_head_right)
        head_center_x = sum(all_head_center_x) / len(all_head_center_x)
        head_center_y = sum(all_head_center_y) / len(all_head_center_y)
        chin_y = max(all_chin_y)
        body_bottom = max(all_body_bottom)

        edge_margin = width * 0.03
        head_margin = 75.0 * (width / 1080.0)

        # Compute open pockets on both sides of the head
        pocket_right_start = head_right + head_margin
        pocket_right_end = width - edge_margin
        open_w_right = max(0.0, pocket_right_end - pocket_right_start)

        pocket_left_start = edge_margin
        pocket_left_end = head_left - head_margin
        open_w_left = max(0.0, pocket_left_end - pocket_left_start)

        # Determine effective side:
        # Side caption ONLY applies when proposed_side was explicitly requested by LLM/punchline ranges.
        chosen_side = None

        # Strict off-center threshold: speaker must be clearly positioned away from center
        # For left caption: speaker MUST be distinctly on the right half
        # For right caption: speaker MUST be distinctly on the left half
        if proposed_side == "right":
            if open_w_right >= width * 0.20 and head_center_x <= width * 0.38 and head_right <= width * 0.55:
                chosen_side = "right"
        elif proposed_side == "left":
            if open_w_left >= width * 0.20 and head_center_x >= width * 0.62 and head_left >= width * 0.45:
                chosen_side = "left"

        if chosen_side == "right":
            target_x = (pocket_right_start + pocket_right_end) / 2.0
            if vertical_slot == "head":
                target_y = max(height * 0.28, min(head_center_y, height * 0.35))
            else:
                target_y = min(height * 0.58, max(chin_y + 100, height * 0.52))
            target_limit = open_w_right * 0.92
            return (chosen_side, target_x, target_y, target_limit)
        elif chosen_side == "left":
            target_x = (pocket_left_start + pocket_left_end) / 2.0
            if vertical_slot == "head":
                target_y = max(height * 0.28, min(head_center_y, height * 0.35))
            else:
                target_y = min(height * 0.58, max(chin_y + 100, height * 0.52))
            target_limit = open_w_left * 0.92
            return (chosen_side, target_x, target_y, target_limit)
        else:
            # Speaker is centered or side pocket is too narrow: place safely below the torso/chest
            target_x = width * 0.50
            target_limit = width * 0.76
            # Below the chin and chest, dynamically computed
            torso_clearing = max(chin_y + height * 0.16, min(body_bottom, height * 0.72) + height * 0.04)
            target_y = min(max(torso_clearing, height * (0.74 if is_multi_style else 0.72)), height * 0.83)
            return (None, target_x, target_y, target_limit)

    except Exception:
        pass

    return (proposed_side, None, None, None)


def _enforce_no_caption_collision(plan):
    """Universal caption anti-collision guard.

    Inspects every phrase in plan['phrases']. If any two words overlap both
    horizontally and vertically, shifts their coordinates apart deterministically
    so that no two words ever collide or obscure each other.
    """
    if not plan or not isinstance(plan, dict):
        return plan

    width = float(plan.get("width", 1080))
    height = float(plan.get("height", 1920))
    unit = min(width / 1080.0, height / 1920.0)

    for phrase in plan.get("phrases", []):
        words = phrase.get("words", [])
        n_words = len(words)
        if n_words <= 1:
            continue

        for _pass in range(6):
            collision_found = False
            for i in range(n_words):
                for j in range(i + 1, n_words):
                    w_a = words[i]
                    w_b = words[j]

                    wa_x = float(w_a.get("x", 0))
                    wa_y = float(w_a.get("y", 0))
                    wb_x = float(w_b.get("x", 0))
                    wb_y = float(w_b.get("y", 0))

                    wa_w = float(w_a.get("width") or 50.0)
                    wb_w = float(w_b.get("width") or 50.0)
                    wa_fs = float(w_a.get("fontSize") or 96.0)
                    wb_fs = float(w_b.get("fontSize") or 96.0)
                    max_fs = max(wa_fs, wb_fs)

                    dx = wb_x - wa_x
                    dy = wb_y - wa_y

                    horiz_overlap = abs(dx) < ((wa_w + wb_w) / 2.0 + 8.0 * unit)
                    vert_overlap = abs(dy) < (max_fs * 0.90)

                    if horiz_overlap and vert_overlap:
                        collision_found = True
                        if abs(dx) < 60.0 * unit:
                            req_dy = max_fs * 1.2
                            needed = max(0.0, req_dy - abs(dy))
                            shift = needed / 2.0
                            if dy >= 0:
                                wa_y -= shift
                                wb_y += shift
                            else:
                                wa_y += shift
                                wb_y -= shift
                        elif abs(dy) < 40.0 * unit:
                            req_dx = (wa_w + wb_w) / 2.0 + 20.0 * unit
                            needed = max(0.0, req_dx - abs(dx))
                            shift = needed / 2.0
                            if dx >= 0:
                                wa_x -= shift
                                wb_x += shift
                            else:
                                wa_x += shift
                                wb_x -= shift
                        else:
                            req_dy = max_fs * 1.2
                            needed = max(0.0, req_dy - abs(dy))
                            shift = needed / 2.0
                            if dy >= 0:
                                wa_y -= shift
                                wb_y += shift
                            else:
                                wa_y += shift
                                wb_y -= shift

                        margin_a = width * 0.04 + wa_w / 2.0
                        margin_b = width * 0.04 + wb_w / 2.0
                        wa_x = max(margin_a, min(width - margin_a, wa_x))
                        wb_x = max(margin_b, min(width - margin_b, wb_x))
                        wa_y = max(height * 0.06, min(height * 0.94, wa_y))
                        wb_y = max(height * 0.06, min(height * 0.94, wb_y))

                        w_a["x"] = round(wa_x, 3)
                        w_a["y"] = round(wa_y, 3)
                        w_b["x"] = round(wb_x, 3)
                        w_b["y"] = round(wb_y, 3)

            if not collision_found:
                break

    return plan


def build_dynamic_plan(transcript, clip_start, clip_end, *, width=1080, height=1920,
                       alignment="bottom", fontsize=44, font_name="Arial",
                       font_color="#FFFFFF", highlight_color="#F8FF62",
                       border_color="#161320", border_width=2, uppercase=False,
                       bg_color="#000000", bg_opacity=0, split_ranges=None,
                       side_punch_ranges=None, style_mode="dynamic", motion_cues=None,
                       video_path=None):
    """Reuse phrase boundaries/keyword ranking; change treatment per phrase.

    Position stays inside the selected band, with compact captions at split
    seams. No identity recognition, random choices, or remote model calls.
    Coordinates and sizes are supplied to both renderers, avoiding text reflow.
    """
    width, height = max(1, int(width)), max(1, int(height))
    unit = min(width / 1080, height / 1920)
    body = _clamp_number(fontsize, 20, 64, 44) * 1.35 * unit
    palette = [highlight_color, "#FF89E5", "#7DE8FF"]
    is_multi_style = (style_mode == "multi_style")
    plan = {"width": width, "height": height, "fontFamily": _sanitize_font_name(font_name),
            "borderColor": border_color, "borderWidth": _clamp_number(border_width, 0, 10, 2) * 1.5 * unit,
            "background": bg_color, "backgroundOpacity": _clamp_number(bg_opacity, 0, 1, 0),
            "styleMode": style_mode,
            "phrases": []}
    previous = None

    cap = None
    if video_path and os.path.exists(video_path):
        try:
            import cv2
            cap = cv2.VideoCapture(video_path)
        except Exception:
            cap = None
    for index, phrase in enumerate(build_story_plan(transcript, clip_start, clip_end, split_ranges)):
        source, key = phrase["words"], phrase["keyword"]
        if _cutaway_covers_range(motion_cues, phrase["start"], phrase["end"]):
            continue
        seam = phrase["layout"] == "seam"
        cue_conflict = _cue_covers_range(motion_cues, phrase["start"], phrase["end"])
        caption_side = None
        if not seam and not cue_conflict:
            for zone in side_punch_ranges or []:
                try:
                    if isinstance(zone, dict):
                        a = float(zone.get("start", 0))
                        b = float(zone.get("end", 0))
                        layout_val = str(zone.get("layout", "")).lower()
                        if "left" in layout_val:
                            direction = ["left"]
                        elif "right" in layout_val or "side_punch" in layout_val:
                            direction = ["right"]
                        else:
                            direction = []
                    elif len(zone) >= 2:
                        a, b = float(zone[0]), float(zone[1])
                        direction = list(zone[2:])
                    else:
                        continue
                    p_mid = (phrase["start"] + phrase["end"]) / 2.0
                    if (a + 0.15) <= p_mid <= (b - 0.15):
                        caption_side = (direction[0] if direction and
                                        direction[0] in ("left", "right") else "right")
                        break
                except (ValueError, TypeError, IndexError):
                    continue
        side = caption_side is not None

        if is_multi_style:
            first = max(0, min(key - 1, len(source) - 3))
            source = source[first:first + 3]
            key -= first

            style_idx = index % 6
            if style_idx == 0:
                variant = "beast"
                phrase_font = "Impact"
                phrase_uc = True
                hero_color = "#82FF00"  # Neon lime
                base_color = "#FFFFFF"
                p_border_color = "#000000"
                p_border_width = 4.5 * unit
                p_shadow = 3.0 * unit
                p_shadow_color = "#000000"
                p_rot = 0
                hero_scale = 1.35 if not seam else 1.0
            elif style_idx == 1:
                variant = "extrude_3d"
                phrase_font = "Poppins"
                phrase_uc = True
                hero_color = "#00E5FF"  # Cyan 3D
                base_color = "#FFFFFF"
                p_border_color = "#000000"
                p_border_width = 3.0 * unit
                p_shadow = 6.0 * unit
                p_shadow_color = "#000000"
                p_rot = 0
                hero_scale = 1.30 if not seam else 1.0
            elif style_idx == 2:
                variant = "comic"
                phrase_font = "Poppins"
                phrase_uc = False
                hero_color = "#FF89E5"  # Hot pink
                base_color = "#FFFFFF"
                p_border_color = "#000000"
                p_border_width = 3.8 * unit
                p_shadow = 2.5 * unit
                p_shadow_color = "#FFFFFF"
                p_rot = 0
                hero_scale = 1.25 if not seam else 1.0
            elif style_idx == 3:
                variant = "wipe"
                phrase_font = "Impact"
                phrase_uc = True
                hero_color = "#FFFFFF"
                base_color = "#7DE8FF"
                p_border_color = "#111827"
                p_border_width = 3.5 * unit
                p_shadow = 2.0 * unit
                p_shadow_color = "#00E5FF"
                p_rot = -4
                hero_scale = 1.35
            elif style_idx == 4:
                variant = "arc"
                phrase_font = "Impact"
                phrase_uc = True
                hero_color = "#FF89E5"
                base_color = "#FFFFFF"
                p_border_color = "#312E81"
                p_border_width = 3.5 * unit
                p_shadow = 3.0 * unit
                p_shadow_color = "#00E5FF"
                p_rot = -5
                hero_scale = 1.35
            else:
                variant = "glitch"
                phrase_font = "Impact"
                phrase_uc = True
                hero_color = "#00FFFF"  # Electric cyan
                base_color = "#E0F2FE"
                p_border_color = "#FF0055"  # Red chromatic
                p_border_width = 3.0 * unit
                p_shadow = 3.0 * unit
                p_shadow_color = "#00FFFF"
                p_rot = -3
                hero_scale = 1.30 if not seam else 1.0
        else:
            variant = ("stack", "scribble", "tilt", "underline", "badge")[index % 5]
            numeric = next((i for i, w in enumerate(source) if any(c.isdigit() for c in w["text"])), None)
            if numeric is not None:
                key = numeric
                if previous != "badge":
                    variant = "badge"
            if variant == previous:
                variant = "underline" if variant != "underline" else "stack"
            previous = variant
            if seam:
                variant = "seam"
            if side:
                variant = "side"
            phrase_font = font_name
            phrase_uc = uppercase
            hero_color = palette[index % len(palette)]
            base_color = font_color
            p_border_color = border_color
            p_border_width = plan["borderWidth"]
            p_shadow = 0.0
            p_shadow_color = "#000000"
            p_rot = -3 if variant == "tilt" else 0
            hero_scale = 1.45 if side else 1.6

        text = [w["text"].upper() if phrase_uc else w["text"] for w in source]
        sizes = [body * (hero_scale if i == key and not seam else 1) for i in range(len(source))]
        row_limit = width * (.38 if side else .68 if is_multi_style else .76)

        # Multi-style phrases and side captions stack words around the hero keyword
        # to ensure large, punchy text without horizontal crowding or overlapping.
        if (is_multi_style and len(source) >= 2) or variant in ("stack", "tilt", "side", "beast"):
            rows = [list(range(key)), [key], list(range(key + 1, len(source)))]
        else:
            rows = [list(range(len(source)))]

        gap = 32 * unit
        estimated_width = sum(_glyph_width(t, phrase_font, size) for t, size in zip(text, sizes)) + gap * max(0, len(source) - 1)
        if not seam and estimated_width > row_limit:
            rows = [list(range(key)), [key], list(range(key + 1, len(source)))]
        rows = [row for row in rows if row]

        # Check for dynamic face and body collision avoidance
        if not seam:
            mid_sec = (phrase["start"] + phrase["end"]) / 2.0
            dyn_res = _evaluate_body_collision(
                cap, mid_sec, width, height, caption_side, alignment, is_multi_style, phrase_end=phrase["end"])
            if len(dyn_res) == 4:
                dyn_side, dyn_cx, dyn_cy, dyn_limit = dyn_res
            else:
                dyn_side, dyn_cx, dyn_cy = dyn_res
                dyn_limit = None

            if dyn_cx is not None and dyn_cy is not None:
                caption_side = dyn_side
                side = caption_side is not None
                center_x = dyn_cx
                center_y = dyn_cy
                if dyn_limit is not None and side:
                    row_limit = min(row_limit, dyn_limit)
                if side and not is_multi_style and variant not in ("seam", "side"):
                    variant = "side"
                if side and len(rows) == 1 and len(source) >= 2:
                    rows = [list(range(key)), [key], list(range(key + 1, len(source)))]
                    rows = [row for row in rows if row]
            else:
                # Fallback when frame detection is unavailable
                head_pos = .28
                bottom_pos = .75 if is_multi_style else .73
                center_y = height * (head_pos if side else
                                     {"top": .22, "middle": .48, "bottom": bottom_pos}.get(alignment, bottom_pos))
                center_x = width * ({"left": .22, "right": .78}.get(caption_side, .50))
        else:
            center_x = width * 0.50
            center_y = height * 0.50

        if cue_conflict:
            # The cue owns the upper band while it plays. The caption leaves the
            # head slot and drops to the subtitle band so the two never overlap.
            caption_side = None
            side = False
            center_x = width * 0.50

        # Calculate dimensions and scale for each row
        row_data = []
        row_heights = []
        for r in rows:
            w_list = [_glyph_width(text[i], phrase_font, sizes[i]) for i in r]
            fit = min(1.0, row_limit / max(1, sum(w_list) + gap * max(0, len(r) - 1)))
            scaled_widths = [w * fit for w in w_list]
            act_gap = gap * fit
            total_w = sum(scaled_widths) + act_gap * max(0, len(r) - 1)
            row_h = max((sizes[i] * fit for i in r), default=body)
            row_data.append({
                "row": r,
                "fit": fit,
                "widths": scaled_widths,
                "gap": act_gap,
                "total": total_w,
                "height": row_h
            })
            row_heights.append(row_h)

        # Space lines comfortably apart without any chance of collision or overlap
        line_gap = max(18.0 * unit, body * 0.35)
        total_block_h = sum(row_heights) + line_gap * max(0, len(rows) - 1)

        if cue_conflict:
            center_y = _caption_band_center(center_y, total_block_h, height)

        # Bound the ENTIRE block as a single rigid unit within safe bounds
        safe_top = height * 0.08
        safe_bottom = height * 0.86
        bounded_center_y = center_y
        if bounded_center_y - total_block_h / 2.0 < safe_top:
            bounded_center_y = safe_top + total_block_h / 2.0
        if bounded_center_y + total_block_h / 2.0 > safe_bottom:
            bounded_center_y = safe_bottom - total_block_h / 2.0

        # Position each row cleanly within the block so vertical overlap is physically impossible
        curr_y = bounded_center_y - total_block_h / 2.0
        words = []
        for row_index, rd in enumerate(row_data):
            row = rd["row"]
            widths = rd["widths"]
            fit = rd["fit"]
            actual_gap = rd["gap"]
            total = rd["total"]
            cy = curr_y + rd["height"] / 2.0
            curr_y += rd["height"] + line_gap

            shift = (row_index - (len(rows) - 1) / 2.0) * 22 * unit if variant in ("tilt", "glitch") else 0
            left = center_x - total / 2.0 + shift

            margin_left = width * 0.05
            margin_right = width * 0.93
            if left + total > margin_right:
                left = margin_right - total
            if left < margin_left:
                left = margin_left

            for i, word_width in zip(row, widths):
                word = source[i]
                words.append({
                    "text": text[i],
                    "startMs": round(word["start"] * 1000),
                    "endMs": round(phrase["end"] * 1000),
                    "x": round(left + word_width / 2.0, 3),
                    "y": round(cy, 3),
                    "width": round(word_width, 3),
                    "fontSize": round(sizes[i] * fit, 3),
                    "color": hero_color if i == key else base_color,
                    "borderColor": p_border_color,
                    "borderWidth": p_border_width,
                    "shadow": p_shadow,
                    "shadowColor": p_shadow_color,
                    "font": phrase_font,
                    "rotation": p_rot if (i == key or variant in ("glitch", "wipe", "arc")) else 0,
                    "decoration": variant if (not is_multi_style and i == key and variant in ("badge", "underline", "scribble")) else "none",
                    "emphasis": i == key,
                    "styleVariant": variant,
                    "layer": 2 if is_multi_style else 1,
                })
                left += word_width + actual_gap
        plan["phrases"].append({"startMs": round(phrase["start"] * 1000),
                                "endMs": round(phrase["end"] * 1000),
                                "variant": variant, "captionSide": caption_side,
                                "words": words})
    if cap is not None:
        try:
            cap.release()
        except Exception:
            pass
    return _enforce_no_caption_collision(plan)


def build_cinematic_plan(transcript, clip_start, clip_end, *, width=1080, height=1920,
                         alignment="bottom", fontsize=52, font_name="Impact",
                         font_color="#FFFFFF", highlight_color="#E8FF00",
                         border_color="#000000", border_width=6, uppercase=True,
                         bg_color="#000000", bg_opacity=0, split_ranges=None,
                         side_punch_ranges=None, motion_cues=None, video_path=None):
    """Build a DynamicCaptionPlan with cinematic word styles.

    Produces phrases where each word gets a styleVariant of "script", "spaced",
    or "regular" — cycling through them so key/emphasis words get the dramatic
    script (Dancing Script) treatment, numbers/short words get spaced (monospace),
    and the rest are regular bold. Words with script/spaced styles also get
    squiggle underlines and the emphasis word can carry a floating emoji.
    """
    width, height = max(1, int(width)), max(1, int(height))
    unit = min(width / 1080, height / 1920)
    body = _clamp_number(fontsize, 20, 80, 52) * 1.30 * unit

    # Cinematic color palette — mirrors the demo HTML
    script_colors = ["#E8FF00", "#FF8C00", "#C840FF"]
    spaced_color = "#E8D5FF"
    regular_color = font_color

    plan = {"width": width, "height": height, "fontFamily": _sanitize_font_name(font_name),
            "borderColor": border_color, "borderWidth": _clamp_number(border_width, 0, 10, 6) * 1.5 * unit,
            "background": bg_color, "backgroundOpacity": _clamp_number(bg_opacity, 0, 1, 0),
            "styleMode": "cinematic_split",
            "phrases": []}

    cap = None
    if video_path and os.path.exists(video_path):
        try:
            import cv2
            cap = cv2.VideoCapture(video_path)
        except Exception:
            cap = None

    for index, phrase in enumerate(build_story_plan(transcript, clip_start, clip_end, split_ranges)):
        source, key = phrase["words"], phrase["keyword"]
        if _cutaway_covers_range(motion_cues, phrase["start"], phrase["end"]):
            continue
        seam = phrase["layout"] == "seam"
        cue_conflict = _cue_covers_range(motion_cues, phrase["start"], phrase["end"])

        # Determine caption side from side_punch_ranges
        caption_side = None
        if not seam and not cue_conflict:
            for zone in side_punch_ranges or []:
                try:
                    if isinstance(zone, dict):
                        a = float(zone.get("start", 0))
                        b = float(zone.get("end", 0))
                        layout_val = str(zone.get("layout", "")).lower()
                        if "left" in layout_val:
                            direction = "left"
                        elif "right" in layout_val or "side_punch" in layout_val:
                            direction = "right"
                        else:
                            continue
                    elif len(zone) >= 2:
                        a, b = float(zone[0]), float(zone[1])
                        direction = zone[2] if len(zone) > 2 and zone[2] in ("left", "right") else "right"
                    else:
                        continue
                    p_mid = (phrase["start"] + phrase["end"]) / 2.0
                    if (a + 0.15) <= p_mid <= (b - 0.15):
                        caption_side = direction
                        break
                except (ValueError, TypeError, IndexError):
                    continue

        side = caption_side is not None
        variant = "cinematic_split"

        # Choose emoji for emphasis words (every 3rd phrase, rotating set)
        emoji_pool = [None, None, None, None, "💡", "🎯", "🚀", "✨", "🔥", "💪"]
        phrase_emoji = emoji_pool[index % len(emoji_pool)]

        # Assign styleVariant per word: emphasis=key gets script, words with
        # digits or short (<=3 chars) get spaced, rest are regular
        word_styles = []
        for i, w in enumerate(source):
            raw = w["text"].strip()
            if i == key:
                word_styles.append("script")
            elif any(c.isdigit() for c in raw) or len(raw) <= 3:
                word_styles.append("spaced")
            else:
                word_styles.append("regular")

        # Format text
        text = []
        for i, w in enumerate(source):
            if word_styles[i] == "script":
                text.append(w["text"].strip().capitalize())
            elif uppercase:
                text.append(w["text"].upper())
            else:
                text.append(w["text"])

        # Sizes: emphasis word is bigger
        sizes = [body * (1.4 if i == key and not seam else 1.0) for i in range(len(source))]
        row_limit = width * (.38 if side else .72)

        # Single-row flow is preferred (matches demo HTML). Only fall back to
        # the 3-row [pre-key, hero, post-key] split when the row is too wide.
        gap = max(45.0 * unit, body * 0.50)
        estimated_width = sum(
            _cinematic_word_width(t, word_styles[i], sizes[i], font_name)
            for i, t in enumerate(text)
        ) + gap * max(0, len(source) - 1)
        if not seam and len(source) >= 2 and estimated_width > row_limit:
            rows = [list(range(key)), [key], list(range(key + 1, len(source)))]
        else:
            rows = [list(range(len(source)))]
        rows = [r for r in rows if r]

        # Body collision avoidance
        if not seam:
            mid_sec = (phrase["start"] + phrase["end"]) / 2.0
            dyn_res = _evaluate_body_collision(cap, mid_sec, width, height, caption_side, alignment, False, phrase_end=phrase["end"])
            if len(dyn_res) == 4:
                dyn_side, dyn_cx, dyn_cy, dyn_limit = dyn_res
            else:
                dyn_side, dyn_cx, dyn_cy = dyn_res
                dyn_limit = None
            if dyn_cx is not None and dyn_cy is not None:
                caption_side = dyn_side
                side = caption_side is not None
                center_x = dyn_cx
                center_y = dyn_cy
                if dyn_limit is not None and side:
                    row_limit = min(row_limit, dyn_limit)
            else:
                head_pos = .28
                bottom_pos = .75
                center_y = height * (head_pos if side else
                                     {"top": .22, "middle": .48, "bottom": bottom_pos}.get(alignment, bottom_pos))
                center_x = width * ({"left": .22, "right": .78}.get(caption_side, .50))
        else:
            center_x = width * 0.50
            center_y = height * 0.50

        if cue_conflict:
            # The cue owns the upper band while it plays. The caption leaves the
            # head slot and drops to the subtitle band so the two never overlap.
            caption_side = None
            side = False
            center_x = width * 0.50

        # Calculate row dimensions
        row_data = []
        row_heights = []
        for r in rows:
            w_list = [_cinematic_word_width(text[i], word_styles[i], sizes[i], font_name) for i in r]
            fit = min(1.0, row_limit / max(1, sum(w_list) + gap * max(0, len(r) - 1)))
            scaled_widths = [w * fit for w in w_list]
            act_gap = gap * fit
            total_w = sum(scaled_widths) + act_gap * max(0, len(r) - 1)
            row_h = max((sizes[i] * fit for i in r), default=body)
            row_data.append({"row": r, "fit": fit, "widths": scaled_widths,
                             "gap": act_gap, "total": total_w, "height": row_h})
            row_heights.append(row_h)

        line_gap = max(42.0 * unit, body * 0.60)
        total_block_h = sum(row_heights) + line_gap * max(0, len(rows) - 1)

        if cue_conflict:
            center_y = _caption_band_center(center_y, total_block_h, height)

        safe_top = height * 0.08
        safe_bottom = height * 0.86
        bounded_center_y = center_y
        if bounded_center_y - total_block_h / 2.0 < safe_top:
            bounded_center_y = safe_top + total_block_h / 2.0
        if bounded_center_y + total_block_h / 2.0 > safe_bottom:
            bounded_center_y = safe_bottom - total_block_h / 2.0

        curr_y = bounded_center_y - total_block_h / 2.0
        words = []
        for row_index, rd in enumerate(row_data):
            row = rd["row"]
            widths = rd["widths"]
            fit = rd["fit"]
            actual_gap = rd["gap"]
            total = rd["total"]
            cy = curr_y + rd["height"] / 2.0
            curr_y += rd["height"] + line_gap

            left = center_x - total / 2.0
            margin_left = width * 0.05
            margin_right = width * 0.93
            if left + total > margin_right:
                left = margin_right - total
            if left < margin_left:
                left = margin_left

            for i, word_width in zip(row, widths):
                word = source[i]
                ws = word_styles[i]
                color_idx = script_colors[index % len(script_colors)]

                # Color assignment per style — mirrors demo HTML
                if ws == "script":
                    word_color = color_idx
                elif ws == "spaced":
                    word_color = spaced_color
                else:
                    word_color = regular_color

                # Squiggle config for script/spaced words
                if ws == "script":
                    squiggle_type = "solid"
                    squiggle_color = word_color
                elif ws == "spaced":
                    squiggle_type = "dashed"
                    squiggle_color = word_color
                else:
                    squiggle_type = None
                    squiggle_color = None

                # Emoji on emphasis word — use the dedicated floatingEmoji field
                emoji_val = phrase_emoji if (i == key and phrase_emoji) else None

                words.append({
                    "text": text[i],
                    "startMs": round(word["start"] * 1000),
                    "endMs": round(phrase["end"] * 1000),
                    "x": round(left + word_width / 2.0, 3),
                    "y": round(cy, 3),
                    "width": round(word_width, 3),
                    "fontSize": round(sizes[i] * fit, 3),
                    "color": word_color,
                    "borderColor": border_color,
                    "borderWidth": _clamp_number(border_width, 0, 10, 6) * 1.5 * unit,
                    "shadow": 4.0 * unit,
                    "shadowColor": "#000000",
                    "font": font_name,
                    "rotation": 0,
                    "decoration": "scribble" if (squiggle_type and i == key) else "none",
                    "emphasis": i == key,
                    "styleVariant": ws,
                    "layer": 2,
                    # Cinematic fields consumed by CinematicSubtitles.tsx
                    "scriptStyle": ws,
                    "squiggleType": squiggle_type,
                    "squiggleColor": squiggle_color,
                    "floatingEmoji": emoji_val,
                })
                left += word_width + actual_gap

        plan["phrases"].append({
            "startMs": round(phrase["start"] * 1000),
            "endMs": round(phrase["end"] * 1000),
            "variant": variant,
            "captionSide": caption_side,
            "words": words,
        })

    if cap is not None:
        try:
            cap.release()
        except Exception:
            pass
    return _enforce_no_caption_collision(plan)


build_cinematic_split_plan = build_cinematic_plan


def render_cinematic(video_path, plan, output_path, timeout=1800, hook_config=None, motion_cues=None):
    """Render the cinematic plan through the Remotion render-service.

    Identical to render_multi_style but with cinematic-appropriate style defaults
    so the SubtitleConfig.style matches what CinematicSubtitles expects.
    """
    from urllib.parse import quote
    from urllib.request import Request, urlopen
    import time

    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
         "stream=width,height,avg_frame_rate,duration", "-of", "json", video_path],
        capture_output=True, text=True, check=True, timeout=30)
    stream = json.loads(probe.stdout)["streams"][0]
    rate_num, rate_den = map(int, stream["avg_frame_rate"].split("/"))
    fps = rate_num / rate_den
    duration = float(stream.get("duration") or 0)
    if duration <= 0:
        duration_probe = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration",
             "-of", "default=nw=1:nk=1", video_path],
            capture_output=True, text=True, check=True, timeout=30)
        duration = float(duration_probe.stdout.strip())

    service = os.environ.get(
        "RENDER_SERVICE_URL",
        "http://renderer:3100" if os.path.exists("/.dockerenv") else "http://127.0.0.1:3100",
    ).rstrip("/")
    job_id = os.path.basename(os.path.dirname(video_path))
    video_url = f"{service}/output/{quote(job_id)}/{quote(os.path.basename(video_path))}"
    payload = {
        "jobId": job_id,
        "clipIndex": _extract_clip_index(video_path),
        "concurrency": os.environ.get("REMOTION_CONCURRENCY", "100%"),
        "props": {
            "videoUrl": video_url,
            "durationInFrames": max(1, round(duration * fps)),
            "fps": fps,
            "width": int(stream["width"]),
            "height": int(stream["height"]),
            "subtitles": {
                "dynamicPlan": plan,
                "captions": [],
                "position": "bottom",
                "style": {
                    "fontFamily": plan["fontFamily"],
                    "fontSize": 52,
                    "fontColor": "#FFFFFF",
                    "highlightColor": "#E8FF00",
                    "borderColor": "#000000",
                    "borderWidth": 6,
                    "bgColor": "#000000",
                    "bgOpacity": 0,
                    "animation": "none",
                },
            },
            "hook": _format_remotion_hook(hook_config, video_path=video_path, height=int(stream["height"])),
            "effects": None,
        },
    }
    payload = _apply_motion_cues(payload, motion_cues)
    request = Request(f"{service}/render", data=json.dumps(payload).encode(),
                      headers={"Content-Type": "application/json"}, method="POST")
    with urlopen(request, timeout=30) as response:
        render_id = json.load(response)["renderId"]

    clip_idx = _extract_clip_index(video_path)
    deadline = time.monotonic() + timeout
    last_reported_pct = -1
    while time.monotonic() < deadline:
        with urlopen(f"{service}/render/{quote(render_id)}", timeout=30) as response:
            status = json.load(response)
        pct = status.get("progress")
        if pct is not None and pct > last_reported_pct and (pct - last_reported_pct >= 10 or pct == 100):
            print(f"   ⏳ Remotion clip {clip_idx + 1} progress: {pct}%", flush=True)
            last_reported_pct = pct
        if status["status"] == "done":
            out_url = status.get("outputUrl") or ""
            if os.path.isabs(out_url) and os.path.exists(out_url):
                rendered = out_url
            else:
                rendered = os.path.join(os.path.dirname(output_path),
                                        os.path.basename(out_url))
            if os.path.exists(rendered):
                os.replace(rendered, output_path)
                return True
            raise FileNotFoundError(f"Remotion rendered video not found at {rendered}")
        if status["status"] == "error":
            raise RuntimeError(status.get("error") or "Remotion render failed")
        time.sleep(.5)
    raise TimeoutError("Remotion render timed out")


def build_beveled_cutout_plan(transcript, clip_start, clip_end, *, width=1080, height=1920,
                              alignment="bottom", fontsize=96, font_name="Jolly Lodger",
                              font_color="#FF9D00", highlight_color="#FFC400",
                              border_color="#1A0500", border_width=8, uppercase=False,
                              bg_color="#000000", bg_opacity=0, split_ranges=None,
                              side_punch_ranges=None, motion_cues=None, video_path=None, **kwargs):
    """Build a DynamicCaptionPlan for the 3D Beveled Cutout preset.

    Groups words into short punchy phrases (2-3 words max) and places them in
    a clean collision-free layout with subtle rotation tilts (-2° to +4°) and a gold
    color shift on emphasis words.
    Integrates MediaPipe & YOLO body collision evaluation from video_path matching
    the architecture of kinetic dynamic captions.
    """
    width, height = max(1, int(width)), max(1, int(height))
    unit = min(width / 1080, height / 1920)
    fs = _clamp_number(fontsize, 30, 200, 96) * unit
    bw = _clamp_number(border_width, 0, 30, 8) * unit

    align_key = str(alignment).lower()
    if align_key == "top":
        base_y = height * 0.22
    elif align_key == "middle":
        base_y = height * 0.50
    else:
        base_y = height * 0.78

    plan = {
        "width": width,
        "height": height,
        "fontFamily": _sanitize_font_name(font_name),
        "fontSize": round(fs, 3),
        "fontColor": font_color,
        "highlightColor": highlight_color,
        "borderColor": border_color,
        "borderWidth": round(bw, 3),
        "background": bg_color,
        "backgroundOpacity": _clamp_number(bg_opacity, 0, 1, 0),
        "styleMode": "beveled_cutout",
        "phrases": [],
    }

    rotations = [-2, -5, 4, 2]

    cap = None
    if video_path and os.path.exists(video_path):
        try:
            import cv2
            cap = cv2.VideoCapture(video_path)
        except Exception:
            cap = None

    # Group words into punchy phrases (2-3 words max, duration <= 1.4s)
    phrases = []
    for p in build_story_plan(transcript, clip_start, clip_end, split_ranges):
        src = p.get("words", [])
        if not src:
            continue
        curr = []
        for w in src:
            adaptive_cap = min(2.0, len(curr) * 0.55 + 0.4)
            if curr and (len(curr) >= 3 or (w["end"] - curr[0]["start"]) > adaptive_cap):
                phrases.append({
                    "words": curr,
                    "start": curr[0]["start"],
                    "end": curr[-1]["end"],
                    "layout": p.get("layout", "standard"),
                })
                curr = []
            curr.append(w)
        if curr:
            phrases.append({
                "words": curr,
                "start": curr[0]["start"],
                "end": curr[-1]["end"],
                "layout": p.get("layout", "standard"),
            })

    side_phrase_count = 0
    for phrase in phrases:
        source = phrase["words"]
        n_words = len(source)
        if n_words == 0:
            continue

        if _cutaway_covers_range(motion_cues, phrase["start"], phrase["end"]):
            continue
        seam = phrase.get("layout") == "seam"
        cue_conflict = _cue_covers_range(motion_cues, phrase["start"], phrase["end"])
        caption_side = None
        if not seam and not cue_conflict:
            for zone in side_punch_ranges or []:
                try:
                    if isinstance(zone, dict):
                        a = float(zone.get("start", 0))
                        b = float(zone.get("end", 0))
                        layout_val = str(zone.get("layout", zone.get("caption_side", ""))).lower()
                        if "left" in layout_val:
                            direction = "left"
                        elif "right" in layout_val or "side_punch" in layout_val:
                            direction = "right"
                        else:
                            continue
                    elif len(zone) >= 3:
                        a, b = float(zone[0]), float(zone[1])
                        dir_str = str(zone[2]).lower()
                        if "left" in dir_str:
                            direction = "left"
                        elif "right" in dir_str or "side_punch" in dir_str:
                            direction = "right"
                        else:
                            continue
                    else:
                        continue
                    p_mid = (phrase["start"] + phrase["end"]) / 2.0
                    if (a + 0.15) <= p_mid <= (b - 0.15):
                        caption_side = direction
                        break
                except (ValueError, TypeError, IndexError):
                    continue

        side = caption_side is not None
        if side:
            vertical_slot = "head" if (side_phrase_count % 2 == 0) else "shoulder"
            side_phrase_count += 1
        else:
            vertical_slot = "bottom"

        # Check for dynamic face and body collision avoidance (YOLO + MediaPipe)
        if not seam:
            mid_sec = (phrase["start"] + phrase["end"]) / 2.0
            dyn_res = _evaluate_body_collision(
                cap, mid_sec, width, height, caption_side, alignment, is_multi_style=False, phrase_end=phrase["end"], vertical_slot=vertical_slot)
            if len(dyn_res) == 4:
                dyn_side, dyn_cx, dyn_cy, dyn_limit = dyn_res
            else:
                dyn_side, dyn_cx, dyn_cy = dyn_res
                dyn_limit = None

            if dyn_cx is not None and dyn_cy is not None:
                caption_side = dyn_side
                side = caption_side is not None
                center_x = dyn_cx
                center_y = dyn_cy
            else:
                if side:
                    head_pos = .32 if vertical_slot == "head" else .52
                    center_y = height * head_pos
                else:
                    bottom_pos = .78
                    center_y = height * {"top": .22, "middle": .50, "bottom": bottom_pos}.get(align_key, bottom_pos)
                center_x = width * ({"left": .22, "right": .78}.get(caption_side, .50))
        else:
            center_x = width * 0.50
            center_y = height * 0.50
            dyn_limit = None

        if cue_conflict:
            # The cue owns the upper band while it plays. The caption leaves the
            # head slot and drops to the subtitle band so the two never overlap.
            caption_side = None
            side = False
            vertical_slot = "bottom"
            center_x = width * 0.50

        head_margin = 75.0 * (width / 1080.0)
        fallback_head_left = width * 0.50
        safe_right_boundary = (center_x + dyn_limit / 2.0) if dyn_limit else (fallback_head_left - head_margin)
        pocket_left_start = width * 0.03
        safe_left_boundary = (center_x - dyn_limit / 2.0) if dyn_limit else (center_x - width * 0.15)
        pocket_right_end = width * 0.97

        if caption_side == "left":
            available_w = max(100.0, safe_right_boundary - pocket_left_start)
        elif caption_side == "right":
            available_w = max(100.0, pocket_right_end - safe_left_boundary)
        else:
            available_w = width * 0.85

        words = []
        if side:
            line_h = max(fs * 1.25, fs + 24.0 * unit)
            for i, word in enumerate(source):
                dy = (i - (n_words - 1) / 2.0) * line_h
                y = center_y + dy
                x = center_x

                rot = rotations[i % len(rotations)]
                word_text = word["text"].upper() if uppercase else word["text"]
                raw_w = max(10.0, _glyph_width(word_text, font_name, fs))

                if raw_w > available_w * 0.90:
                    fit = (available_w * 0.90) / raw_w
                    word_fs = fs * fit
                    word_w = raw_w * fit
                else:
                    word_fs = fs
                    word_w = raw_w

                if caption_side == "left":
                    min_x = pocket_left_start + word_w / 2.0
                    max_x = safe_right_boundary - word_w / 2.0
                    if min_x > max_x:
                        x = (pocket_left_start + safe_right_boundary) / 2.0
                    else:
                        x = max(min_x, min(max_x, x))
                elif caption_side == "right":
                    min_x = safe_left_boundary + word_w / 2.0
                    max_x = pocket_right_end - word_w / 2.0
                    if min_x > max_x:
                        x = (safe_left_boundary + pocket_right_end) / 2.0
                    else:
                        x = max(min_x, min(max_x, x))
                else:
                    margin_l = width * 0.05 + word_w / 2.0
                    margin_r = width * 0.95 - word_w / 2.0
                    x = max(margin_l, min(margin_r, x))

                y = max(height * 0.08, min(height * 0.90, y))

                emphasis = (i >= n_words // 2)
                col = highlight_color if emphasis else font_color

                words.append({
                    "text": word_text,
                    "startMs": round(word["start"] * 1000),
                    "endMs": round(phrase["end"] * 1000),
                    "x": round(x, 3),
                    "y": round(y, 3),
                    "width": round(word_w, 3),
                    "fontSize": round(word_fs, 3),
                    "color": col,
                    "rotation": rot,
                    "decoration": "none",
                    "emphasis": emphasis,
                    "borderColor": border_color,
                    "borderWidth": round(bw, 3),
                    "shadow": round(6.0 * unit, 3),
                    "shadowColor": "#000000",
                    "font": _sanitize_font_name(font_name),
                    "styleVariant": "beveled_cutout",
                })
        else:
            text_list = [w["text"].upper() if uppercase else w["text"] for w in source]
            w_list = [max(10.0, _glyph_width(t, font_name, fs)) for t in text_list]
            gap = max(24.0 * unit, fs * 0.28)
            row_limit = width * 0.85
            total_w = sum(w_list) + gap * max(0, n_words - 1)
            line_h = max(fs * 1.25, fs + 24.0 * unit)
            one_row = total_w <= row_limit or n_words <= 2
            if cue_conflict:
                # Two rows reach 1.1 line heights above and below the middle.
                center_y = _caption_band_center(center_y, (1.0 if one_row else 2.1) * line_h, height)

            if one_row:
                fit = min(1.0, row_limit / max(1.0, total_w))
                scaled_w = [w * fit for w in w_list]
                scaled_fs = [fs * fit for _ in w_list]
                act_gap = gap * fit
                act_total = sum(scaled_w) + act_gap * max(0, n_words - 1)
                start_x = center_x - act_total / 2.0
                curr_x = start_x

                for i, word in enumerate(source):
                    w_w = scaled_w[i]
                    w_fs = scaled_fs[i]
                    x = curr_x + w_w / 2.0
                    curr_x += w_w + act_gap
                    y = center_y

                    margin_l = width * 0.05 + w_w / 2.0
                    margin_r = width * 0.95 - w_w / 2.0
                    x = max(margin_l, min(margin_r, x))
                    y = max(height * 0.08, min(height * 0.90, y))

                    rot = rotations[i % len(rotations)]
                    word_text = text_list[i]
                    emphasis = (i >= n_words // 2)
                    col = highlight_color if emphasis else font_color

                    words.append({
                        "text": word_text,
                        "startMs": round(word["start"] * 1000),
                        "endMs": round(phrase["end"] * 1000),
                        "x": round(x, 3),
                        "y": round(y, 3),
                        "width": round(w_w, 3),
                        "fontSize": round(w_fs, 3),
                        "color": col,
                        "rotation": rot,
                        "decoration": "none",
                        "emphasis": emphasis,
                        "borderColor": border_color,
                        "borderWidth": round(bw, 3),
                        "shadow": round(6.0 * unit, 3),
                        "shadowColor": "#000000",
                        "font": _sanitize_font_name(font_name),
                        "styleVariant": "beveled_cutout",
                    })
            else:
                mid = (n_words + 1) // 2
                row_specs = [
                    (list(range(0, mid)), center_y - 0.55 * line_h),
                    (list(range(mid, n_words)), center_y + 0.55 * line_h),
                ]
                for r_indices, r_y in row_specs:
                    row_w_list = [w_list[k] for k in r_indices]
                    row_n = len(r_indices)
                    row_total_w = sum(row_w_list) + gap * max(0, row_n - 1)
                    row_fit = min(1.0, row_limit / max(1.0, row_total_w))
                    row_scaled_w = [w * row_fit for w in row_w_list]
                    row_scaled_fs = [fs * row_fit for _ in row_w_list]
                    row_act_gap = gap * row_fit
                    row_act_total = sum(row_scaled_w) + row_act_gap * max(0, row_n - 1)
                    start_x = center_x - row_act_total / 2.0
                    curr_x = start_x

                    for idx_in_row, orig_idx in enumerate(r_indices):
                        word = source[orig_idx]
                        w_w = row_scaled_w[idx_in_row]
                        w_fs = row_scaled_fs[idx_in_row]
                        x = curr_x + w_w / 2.0
                        curr_x += w_w + row_act_gap
                        y = r_y

                        margin_l = width * 0.05 + w_w / 2.0
                        margin_r = width * 0.95 - w_w / 2.0
                        x = max(margin_l, min(margin_r, x))
                        y = max(height * 0.08, min(height * 0.90, y))

                        rot = rotations[orig_idx % len(rotations)]
                        word_text = text_list[orig_idx]
                        emphasis = (orig_idx >= n_words // 2)
                        col = highlight_color if emphasis else font_color

                        words.append({
                            "text": word_text,
                            "startMs": round(word["start"] * 1000),
                            "endMs": round(phrase["end"] * 1000),
                            "x": round(x, 3),
                            "y": round(y, 3),
                            "width": round(w_w, 3),
                            "fontSize": round(w_fs, 3),
                            "color": col,
                            "rotation": rot,
                            "decoration": "none",
                            "emphasis": emphasis,
                            "borderColor": border_color,
                            "borderWidth": round(bw, 3),
                            "shadow": round(6.0 * unit, 3),
                            "shadowColor": "#000000",
                            "font": _sanitize_font_name(font_name),
                            "styleVariant": "beveled_cutout",
                        })

        plan["phrases"].append({
            "startMs": round(phrase["start"] * 1000),
            "endMs": round(phrase["end"] * 1000),
            "variant": "beveled_cutout",
            "captionSide": caption_side,
            "verticalSlot": vertical_slot,
            "words": words,
        })

    if cap is not None:
        try:
            cap.release()
        except Exception:
            pass

    return _enforce_no_caption_collision(plan)


def render_beveled_cutout(plan, video_path, output_path, timeout=1800, hook_config=None, motion_cues=None):
    """Render the beveled cutout dynamic plan via Remotion service.

    Sends render request to Remotion service (http://127.0.0.1:3100/render)
    using composition ShortVideo with dynamicPlan = plan.
    Returns True if render succeeds, False otherwise. (NO ASS fallback!).
    """
    from urllib.parse import quote
    from urllib.request import Request, urlopen
    import time

    try:
        probe = subprocess.run(
            ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
             "stream=width,height,avg_frame_rate,duration", "-of", "json", video_path],
            capture_output=True, text=True, check=True, timeout=30)
        stream = json.loads(probe.stdout)["streams"][0]
        rate_num, rate_den = map(int, stream["avg_frame_rate"].split("/"))
        fps = rate_num / rate_den
        duration = float(stream.get("duration") or 0)
        if duration <= 0:
            duration_probe = subprocess.run(
                ["ffprobe", "-v", "error", "-show_entries", "format=duration",
                 "-of", "default=nw=1:nk=1", video_path],
                capture_output=True, text=True, check=True, timeout=30)
            duration = float(duration_probe.stdout.strip())

        service = os.environ.get(
            "RENDER_SERVICE_URL",
            "http://renderer:3100" if os.path.exists("/.dockerenv") else "http://127.0.0.1:3100",
        ).rstrip("/")
        job_id = os.path.basename(os.path.dirname(video_path))
        video_url = f"{service}/output/{quote(job_id)}/{quote(os.path.basename(video_path))}"
        payload = {
            "jobId": job_id,
            "clipIndex": _extract_clip_index(video_path),
            "concurrency": os.environ.get("REMOTION_CONCURRENCY", "100%"),
            "props": {
                "videoUrl": video_url,
                "durationInFrames": max(1, round(duration * fps)),
                "fps": fps,
                "width": int(stream["width"]),
                "height": int(stream["height"]),
                "subtitles": {
                    "dynamicPlan": plan,
                    "captions": [],
                    "position": "bottom",
                    "style": {
                        "fontFamily": plan.get("fontFamily", "Jolly Lodger"),
                        "fontSize": plan.get("fontSize", 96),
                        "fontColor": plan.get("fontColor", "#FF9D00"),
                        "highlightColor": plan.get("highlightColor", "#FFC400"),
                        "borderColor": plan.get("borderColor", "#1A0500"),
                        "borderWidth": plan.get("borderWidth", 8),
                        "bgColor": "#000000",
                        "bgOpacity": 0,
                        "animation": "pop",
                    },
                },
                "hook": _format_remotion_hook(hook_config, video_path=video_path, height=int(stream["height"])),
                "effects": None,
            },
        }
        payload = _apply_motion_cues(payload, motion_cues)
        request = Request(f"{service}/render", data=json.dumps(payload).encode(),
                          headers={"Content-Type": "application/json"}, method="POST")
        with urlopen(request, timeout=30) as response:
            render_id = json.load(response)["renderId"]

        clip_idx = _extract_clip_index(video_path)
        deadline = time.monotonic() + timeout
        last_reported_pct = -1
        while time.monotonic() < deadline:
            with urlopen(f"{service}/render/{quote(render_id)}", timeout=30) as response:
                status = json.load(response)
            pct = status.get("progress")
            if pct is not None and pct > last_reported_pct and (pct - last_reported_pct >= 10 or pct == 100):
                print(f"   ⏳ Remotion clip {clip_idx + 1} progress: {pct}%", flush=True)
                last_reported_pct = pct
            if status["status"] == "done":
                out_url = status.get("outputUrl") or ""
                if os.path.isabs(out_url) and os.path.exists(out_url):
                    rendered = out_url
                else:
                    rendered = os.path.join(os.path.dirname(output_path),
                                            os.path.basename(out_url))
                if os.path.exists(rendered):
                    os.replace(rendered, output_path)
                    return True
                return False
            if status["status"] == "error":
                return False
            time.sleep(.5)
        return False
    except Exception as e:
        print(f"[beveled_cutout] Remotion render failed: {e}")
        return False


def build_slime_drip_plan(transcript, clip_start, clip_end, *, width=1080, height=1920,
                          alignment="bottom", fontsize=96, font_name="Rubik Wet Paint",
                          font_color="#FB740C", highlight_color="#FFD304",
                          border_color="#000000", border_width=8, uppercase=True,
                          bg_color="#000000", bg_opacity=0.0, split_ranges=None,
                          side_punch_ranges=None, motion_cues=None, video_path=None, **kwargs):
    """Build a DynamicCaptionPlan for the Slime Drip preset.

    Groups words into punchy phrases (2-3 words max, duration <= 1.4s) with subtle
    comic tilt rotations (-3° to +3°), deep purple shadow (#413C56), and high-contrast
    dripping melting look. Fully collision-aware with MediaPipe face and YOLO body
    tracking so captions strictly avoid the speaker's face.
    """
    width, height = max(1, int(width)), max(1, int(height))
    unit = min(width / 1080, height / 1920)
    fs = _clamp_number(fontsize, 30, 200, 96) * unit
    bw = _clamp_number(border_width, 0, 30, 8) * unit

    align_key = str(alignment).lower()
    if align_key == "top":
        base_y = height * 0.22
    elif align_key == "middle":
        base_y = height * 0.50
    else:
        base_y = height * 0.78

    plan = {
        "width": width,
        "height": height,
        "fontFamily": _sanitize_font_name(font_name),
        "fontSize": round(fs, 3),
        "fontColor": font_color,
        "highlightColor": highlight_color,
        "borderColor": border_color,
        "borderWidth": round(bw, 3),
        "background": bg_color,
        "backgroundOpacity": _clamp_number(bg_opacity, 0, 1, 0),
        "styleMode": "slime_drip",
        "phrases": [],
    }

    rotations = [-3, 2, -2, 3]

    cap = None
    if video_path and os.path.exists(video_path):
        try:
            import cv2
            cap = cv2.VideoCapture(video_path)
        except Exception:
            cap = None

    # Group words into punchy phrases (2-3 words max, duration <= 1.4s)
    phrases = []
    for p in build_story_plan(transcript, clip_start, clip_end, split_ranges):
        src = p.get("words", [])
        if not src:
            continue
        curr = []
        for w in src:
            adaptive_cap = min(2.0, len(curr) * 0.55 + 0.4)
            if curr and (len(curr) >= 3 or (w["end"] - curr[0]["start"]) > adaptive_cap):
                phrases.append({
                    "words": curr,
                    "start": curr[0]["start"],
                    "end": curr[-1]["end"],
                    "layout": p.get("layout", "standard"),
                })
                curr = []
            curr.append(w)
        if curr:
            phrases.append({
                "words": curr,
                "start": curr[0]["start"],
                "end": curr[-1]["end"],
                "layout": p.get("layout", "standard"),
            })

    side_phrase_count = 0
    for phrase in phrases:
        source = phrase["words"]
        n_words = len(source)
        if n_words == 0:
            continue

        if _cutaway_covers_range(motion_cues, phrase["start"], phrase["end"]):
            continue
        seam = phrase.get("layout") == "seam"
        cue_conflict = _cue_covers_range(motion_cues, phrase["start"], phrase["end"])
        caption_side = None
        if not seam and not cue_conflict:
            for zone in side_punch_ranges or []:
                try:
                    if isinstance(zone, dict):
                        a = float(zone.get("start", 0))
                        b = float(zone.get("end", 0))
                        layout_val = str(zone.get("layout", zone.get("caption_side", ""))).lower()
                        if "left" in layout_val:
                            direction = "left"
                        elif "right" in layout_val or "side_punch" in layout_val:
                            direction = "right"
                        else:
                            continue
                    elif len(zone) >= 3:
                        a, b = float(zone[0]), float(zone[1])
                        dir_str = str(zone[2]).lower()
                        if "left" in dir_str:
                            direction = "left"
                        elif "right" in dir_str or "side_punch" in dir_str:
                            direction = "right"
                        else:
                            continue
                    else:
                        continue
                    p_mid = (phrase["start"] + phrase["end"]) / 2.0
                    if (a + 0.15) <= p_mid <= (b - 0.15):
                        caption_side = direction
                        break
                except (ValueError, TypeError, IndexError):
                    continue

        side = caption_side is not None
        if side:
            vertical_slot = "head" if (side_phrase_count % 2 == 0) else "shoulder"
            side_phrase_count += 1
        else:
            vertical_slot = "bottom"

        # Dynamic face and body collision avoidance (YOLO + MediaPipe)
        if not seam:
            mid_sec = (phrase["start"] + phrase["end"]) / 2.0
            dyn_res = _evaluate_body_collision(
                cap, mid_sec, width, height, caption_side, alignment, is_multi_style=False, phrase_end=phrase["end"], vertical_slot=vertical_slot)
            if len(dyn_res) == 4:
                dyn_side, dyn_cx, dyn_cy, dyn_limit = dyn_res
            else:
                dyn_side, dyn_cx, dyn_cy = dyn_res
                dyn_limit = None

            if dyn_cx is not None and dyn_cy is not None:
                caption_side = dyn_side
                side = caption_side is not None
                center_x = dyn_cx
                center_y = dyn_cy
            else:
                if side:
                    head_pos = .32 if vertical_slot == "head" else .52
                    center_y = height * head_pos
                else:
                    bottom_pos = .78
                    center_y = height * {"top": .22, "middle": .50, "bottom": bottom_pos}.get(align_key, bottom_pos)
                center_x = width * ({"left": .22, "right": .78}.get(caption_side, .50))
        else:
            center_x = width * 0.50
            center_y = height * 0.50
            dyn_limit = None

        if cue_conflict:
            # The cue owns the upper band while it plays. The caption leaves the
            # head slot and drops to the subtitle band so the two never overlap.
            caption_side = None
            side = False
            vertical_slot = "bottom"
            center_x = width * 0.50

        head_margin = 75.0 * (width / 1080.0)
        fallback_head_left = width * 0.50
        safe_right_boundary = (center_x + dyn_limit / 2.0) if dyn_limit else (fallback_head_left - head_margin)
        pocket_left_start = width * 0.03
        safe_left_boundary = (center_x - dyn_limit / 2.0) if dyn_limit else (center_x - width * 0.15)
        pocket_right_end = width * 0.97

        if caption_side == "left":
            available_w = max(100.0, safe_right_boundary - pocket_left_start)
        elif caption_side == "right":
            available_w = max(100.0, pocket_right_end - safe_left_boundary)
        else:
            available_w = width * 0.85

        words = []
        if side:
            line_h = max(fs * 1.25, fs + 24.0 * unit)
            for i, word in enumerate(source):
                dy = (i - (n_words - 1) / 2.0) * line_h
                y = center_y + dy
                x = center_x

                rot = rotations[i % len(rotations)]
                word_text = word["text"].upper() if uppercase else word["text"]
                raw_w = max(10.0, _glyph_width(word_text, font_name, fs))

                if raw_w > available_w * 0.90:
                    fit = (available_w * 0.90) / raw_w
                    word_fs = fs * fit
                    word_w = raw_w * fit
                else:
                    word_fs = fs
                    word_w = raw_w

                if caption_side == "left":
                    min_x = pocket_left_start + word_w / 2.0
                    max_x = safe_right_boundary - word_w / 2.0
                    if min_x > max_x:
                        x = (pocket_left_start + safe_right_boundary) / 2.0
                    else:
                        x = max(min_x, min(max_x, x))
                elif caption_side == "right":
                    min_x = safe_left_boundary + word_w / 2.0
                    max_x = pocket_right_end - word_w / 2.0
                    if min_x > max_x:
                        x = (safe_left_boundary + pocket_right_end) / 2.0
                    else:
                        x = max(min_x, min(max_x, x))
                else:
                    margin_l = width * 0.05 + word_w / 2.0
                    margin_r = width * 0.95 - word_w / 2.0
                    x = max(margin_l, min(margin_r, x))

                y = max(height * 0.08, min(height * 0.90, y))

                emphasis = (i >= n_words // 2)
                col = highlight_color if emphasis else font_color

                words.append({
                    "text": word_text,
                    "startMs": round(word["start"] * 1000),
                    "endMs": round(phrase["end"] * 1000),
                    "x": round(x, 3),
                    "y": round(y, 3),
                    "width": round(word_w, 3),
                    "fontSize": round(word_fs, 3),
                    "color": col,
                    "rotation": rot,
                    "decoration": "none",
                    "emphasis": emphasis,
                    "borderColor": border_color,
                    "borderWidth": round(bw, 3),
                    "shadow": round(6.0 * unit, 3),
                    "shadowColor": "#413C56",
                    "font": _sanitize_font_name(font_name),
                    "styleVariant": "slime_drip",
                })
        else:
            text_list = [w["text"].upper() if uppercase else w["text"] for w in source]
            w_list = [max(10.0, _glyph_width(t, font_name, fs)) for t in text_list]
            gap = max(24.0 * unit, fs * 0.28)
            row_limit = width * 0.85
            total_w = sum(w_list) + gap * max(0, n_words - 1)
            line_h = max(fs * 1.25, fs + 24.0 * unit)
            one_row = total_w <= row_limit or n_words <= 2
            if cue_conflict:
                # Two rows reach 1.1 line heights above and below the middle.
                center_y = _caption_band_center(center_y, (1.0 if one_row else 2.1) * line_h, height)

            if one_row:
                fit = min(1.0, row_limit / max(1.0, total_w))
                scaled_w = [w * fit for w in w_list]
                scaled_fs = [fs * fit for _ in w_list]
                act_gap = gap * fit
                act_total = sum(scaled_w) + act_gap * max(0, n_words - 1)
                start_x = center_x - act_total / 2.0
                curr_x = start_x

                for i, word in enumerate(source):
                    w_w = scaled_w[i]
                    w_fs = scaled_fs[i]
                    x = curr_x + w_w / 2.0
                    curr_x += w_w + act_gap
                    y = center_y

                    margin_l = width * 0.05 + w_w / 2.0
                    margin_r = width * 0.95 - w_w / 2.0
                    x = max(margin_l, min(margin_r, x))
                    y = max(height * 0.08, min(height * 0.90, y))

                    rot = rotations[i % len(rotations)]
                    word_text = text_list[i]
                    emphasis = (i >= n_words // 2)
                    col = highlight_color if emphasis else font_color

                    words.append({
                        "text": word_text,
                        "startMs": round(word["start"] * 1000),
                        "endMs": round(phrase["end"] * 1000),
                        "x": round(x, 3),
                        "y": round(y, 3),
                        "width": round(w_w, 3),
                        "fontSize": round(w_fs, 3),
                        "color": col,
                        "rotation": rot,
                        "decoration": "none",
                        "emphasis": emphasis,
                        "borderColor": border_color,
                        "borderWidth": round(bw, 3),
                        "shadow": round(6.0 * unit, 3),
                        "shadowColor": "#413C56",
                        "font": _sanitize_font_name(font_name),
                        "styleVariant": "slime_drip",
                    })
            else:
                mid = (n_words + 1) // 2
                row_specs = [
                    (list(range(0, mid)), center_y - 0.55 * line_h),
                    (list(range(mid, n_words)), center_y + 0.55 * line_h),
                ]
                for r_indices, r_y in row_specs:
                    row_w_list = [w_list[k] for k in r_indices]
                    row_n = len(r_indices)
                    row_total_w = sum(row_w_list) + gap * max(0, row_n - 1)
                    row_fit = min(1.0, row_limit / max(1.0, row_total_w))
                    row_scaled_w = [w * row_fit for w in row_w_list]
                    row_scaled_fs = [fs * row_fit for _ in row_w_list]
                    row_act_gap = gap * row_fit
                    row_act_total = sum(row_scaled_w) + row_act_gap * max(0, row_n - 1)
                    start_x = center_x - row_act_total / 2.0
                    curr_x = start_x

                    for idx_in_row, orig_idx in enumerate(r_indices):
                        word = source[orig_idx]
                        w_w = row_scaled_w[idx_in_row]
                        w_fs = row_scaled_fs[idx_in_row]
                        x = curr_x + w_w / 2.0
                        curr_x += w_w + row_act_gap
                        y = r_y

                        margin_l = width * 0.05 + w_w / 2.0
                        margin_r = width * 0.95 - w_w / 2.0
                        x = max(margin_l, min(margin_r, x))
                        y = max(height * 0.08, min(height * 0.90, y))

                        rot = rotations[orig_idx % len(rotations)]
                        word_text = text_list[orig_idx]
                        emphasis = (orig_idx >= n_words // 2)
                        col = highlight_color if emphasis else font_color

                        words.append({
                            "text": word_text,
                            "startMs": round(word["start"] * 1000),
                            "endMs": round(phrase["end"] * 1000),
                            "x": round(x, 3),
                            "y": round(y, 3),
                            "width": round(w_w, 3),
                            "fontSize": round(w_fs, 3),
                            "color": col,
                            "rotation": rot,
                            "decoration": "none",
                            "emphasis": emphasis,
                            "borderColor": border_color,
                            "borderWidth": round(bw, 3),
                            "shadow": round(6.0 * unit, 3),
                            "shadowColor": "#413C56",
                            "font": _sanitize_font_name(font_name),
                            "styleVariant": "slime_drip",
                        })

        plan["phrases"].append({
            "startMs": round(phrase["start"] * 1000),
            "endMs": round(phrase["end"] * 1000),
            "variant": "slime_drip",
            "captionSide": caption_side,
            "verticalSlot": vertical_slot,
            "words": words,
        })

    if cap is not None:
        try:
            cap.release()
        except Exception:
            pass

    return _enforce_no_caption_collision(plan)


def render_slime_drip(plan, video_path, output_path, timeout=1800, hook_config=None, motion_cues=None):
    """Render the slime drip dynamic plan via Remotion service.

    Sends render request to Remotion service (http://127.0.0.1:3100/render)
    using composition ShortVideo with dynamicPlan = plan.
    Returns True if render succeeds, False otherwise.
    """
    from urllib.parse import quote
    from urllib.request import Request, urlopen
    import time

    try:
        probe = subprocess.run(
            ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
             "stream=width,height,avg_frame_rate,duration", "-of", "json", video_path],
            capture_output=True, text=True, check=True, timeout=30)
        stream = json.loads(probe.stdout)["streams"][0]
        rate_num, rate_den = map(int, stream["avg_frame_rate"].split("/"))
        fps = rate_num / rate_den
        duration = float(stream.get("duration") or 0)
        if duration <= 0:
            duration_probe = subprocess.run(
                ["ffprobe", "-v", "error", "-show_entries", "format=duration",
                 "-of", "default=nw=1:nk=1", video_path],
                capture_output=True, text=True, check=True, timeout=30)
            duration = float(duration_probe.stdout.strip())

        service = os.environ.get(
            "RENDER_SERVICE_URL",
            "http://renderer:3100" if os.path.exists("/.dockerenv") else "http://127.0.0.1:3100",
        ).rstrip("/")
        job_id = os.path.basename(os.path.dirname(video_path))
        video_url = f"{service}/output/{quote(job_id)}/{quote(os.path.basename(video_path))}"
        payload = {
            "jobId": job_id,
            "clipIndex": _extract_clip_index(video_path),
            "concurrency": os.environ.get("REMOTION_CONCURRENCY", "100%"),
            "props": {
                "videoUrl": video_url,
                "durationInFrames": max(1, round(duration * fps)),
                "fps": fps,
                "width": int(stream["width"]),
                "height": int(stream["height"]),
                "subtitles": {
                    "dynamicPlan": plan,
                    "captions": [],
                    "position": "bottom",
                    "style": {
                        "fontFamily": plan.get("fontFamily", "Rubik Wet Paint"),
                        "fontSize": plan.get("fontSize", 96),
                        "fontColor": plan.get("fontColor", "#FB740C"),
                        "highlightColor": plan.get("highlightColor", "#FFD304"),
                        "borderColor": plan.get("borderColor", "#000000"),
                        "borderWidth": plan.get("borderWidth", 8),
                        "bgColor": "#000000",
                        "bgOpacity": 0,
                        "animation": "pop",
                    },
                },
                "hook": _format_remotion_hook(hook_config, video_path=video_path, height=int(stream["height"])),
                "effects": None,
            },
        }
        payload = _apply_motion_cues(payload, motion_cues)
        request = Request(f"{service}/render", data=json.dumps(payload).encode(),
                          headers={"Content-Type": "application/json"}, method="POST")
        with urlopen(request, timeout=30) as response:
            render_id = json.load(response)["renderId"]

        clip_idx = _extract_clip_index(video_path)
        deadline = time.monotonic() + timeout
        last_reported_pct = -1
        while time.monotonic() < deadline:
            with urlopen(f"{service}/render/{quote(render_id)}", timeout=30) as response:
                status = json.load(response)
            pct = status.get("progress")
            if pct is not None and pct > last_reported_pct and (pct - last_reported_pct >= 10 or pct == 100):
                print(f"   ⏳ Remotion clip {clip_idx + 1} progress: {pct}%", flush=True)
                last_reported_pct = pct
            if status["status"] == "done":
                out_url = status.get("outputUrl") or ""
                if os.path.isabs(out_url) and os.path.exists(out_url):
                    rendered = out_url
                else:
                    rendered = os.path.join(os.path.dirname(output_path),
                                            os.path.basename(out_url))
                if os.path.exists(rendered):
                    os.replace(rendered, output_path)
                    return True
                return False
            if status["status"] == "error":
                return False
            time.sleep(.5)
        return False
    except Exception as e:
        print(f"[slime_drip] Remotion render failed: {e}")
        return False


# A motion cue plays in the upper band of the frame, so a caption that overlaps
# it has to move down to the subtitle band instead of the head slot.
MOTION_CUE_CAPTION_BAND_TOP = 0.70
MOTION_CUE_CAPTION_BAND_BOTTOM = 0.84
MOTION_CUE_CAPTION_BAND_FALLBACK = 0.78


def _caption_band_center(center_y, block_height, height):
    """Keep the whole caption box inside the subtitle band.

    The band check has to use the text box bounds, not its middle: a tall or
    two-line caption whose centre sits in the band still reaches up into the
    cue area above it.
    """
    band_top = height * MOTION_CUE_CAPTION_BAND_TOP
    band_bottom = height * MOTION_CUE_CAPTION_BAND_BOTTOM
    half = max(0.0, float(block_height)) / 2.0
    if band_top <= center_y - half and center_y + half <= band_bottom:
        return center_y
    if band_top + 2.0 * half <= band_bottom:
        return min(max(height * MOTION_CUE_CAPTION_BAND_FALLBACK, band_top + half),
                   band_bottom - half)
    # Taller than the band itself, so only the top edge can be kept clear.
    return band_top + half


def _cue_covers_range(cues, start_sec, end_sec):
    """True when a motion cue is on screen during this clip-relative window."""
    for cue in cues or []:
        if not isinstance(cue, dict):
            continue
        try:
            cue_start = float(cue.get("start_offset", 0))
            cue_end = cue_start + float(cue.get("duration", 0))
        except (TypeError, ValueError):
            continue
        if cue_end <= cue_start:
            continue
        if start_sec < cue_end and cue_start < end_sec:
            return True
    return False


def _cutaway_covers_range(cues, start_sec, end_sec):
    """True when a full-screen cutaway motion cue hides this subtitle window.

    A cutaway takes over the frame, so captions inside its window are skipped.
    Boundary-safe: a phrase only counts as covered when its midpoint sits in
    the cue or the overlap is at least 0.15s, so the last word before the
    cutaway and the first word after it still show on time.
    """
    if not cues:
        return False
    cutaways = [
        c for c in cues
        if isinstance(c, dict) and (
            str(c.get("mode") or "cutaway") == "cutaway"
            or (str(c.get("mode") or "") == "behind_head" and c.get("hide_bottom_caption"))
        )
    ]
    if not cutaways:
        return False
    midpoint = (float(start_sec) + float(end_sec)) / 2.0
    for cue in cutaways:
        try:
            cue_start = float(cue.get("start_offset", 0))
            cue_end = cue_start + float(cue.get("duration", 0))
        except (TypeError, ValueError):
            continue
        if cue_end <= cue_start:
            continue
        if cue_start <= midpoint <= cue_end:
            return True
        overlap = min(float(end_sec), cue_end) - max(float(start_sec), cue_start)
        if overlap >= 0.15:
            return True
    return False


def build_neon_scribble_plan(transcript, clip_start, clip_end, *, width=1080, height=1920,
                             alignment="bottom", fontsize=84, font_name="Outfit",
                             font_color="#FFFFFF", highlight_color="#00F5D4",
                             border_color="#000000", border_width=4, uppercase=False,
                             bg_color="#000000", bg_opacity=0.0, split_ranges=None,
                             side_punch_ranges=None, motion_cues=None, video_path=None, **kwargs):
    """Build a DynamicCaptionPlan for the Neon Scribble preset.

    Groups words into punchy phrases (2-4 words per phrase, <= 1.6s duration)
    with keyword script emphasis (Caveat or Outfit bold, cyan/green highlight #00F5D4 / #22C55E),
    and neon scribble paths (5 viral preset variations cycling per phrase).
    Integrates multi-frame face & YOLO body tracking for side punch collision avoidance.

    motion_cues: clip-relative motion graphic cues. A cue takes over the upper
    band of the frame while it plays, so phrases inside a cue window move to
    the subtitle band instead of the head slot.
    """
    width, height = max(1, int(width)), max(1, int(height))
    unit = min(width / 1080, height / 1920)
    fs = _clamp_number(fontsize, 30, 200, 84) * unit
    bw = _clamp_number(border_width, 0, 30, 4) * unit

    align_key = str(alignment).lower()
    if align_key == "top":
        base_y = height * 0.22
    elif align_key == "middle":
        base_y = height * 0.50
    else:
        base_y = height * 0.78

    plan = {
        "width": width,
        "height": height,
        "fontFamily": _sanitize_font_name(font_name),
        "fontSize": round(fs, 3),
        "fontColor": font_color,
        "highlightColor": highlight_color,
        "borderColor": border_color,
        "borderWidth": round(bw, 3),
        "background": bg_color,
        "backgroundOpacity": _clamp_number(bg_opacity, 0, 1, 0),
        "styleMode": "neon_scribble",
        "phrases": [],
    }

    # Group words into punchy phrases (2-4 words max, duration <= 1.6s)
    phrases = []
    for p in build_story_plan(transcript, clip_start, clip_end, split_ranges):
        src = p.get("words", [])
        if not src:
            continue
        curr = []
        for w in src:
            adaptive_cap = min(2.5, len(curr) * 0.55 + 0.4)
            if curr and (len(curr) >= 4 or (w["end"] - curr[0]["start"]) > adaptive_cap):
                phrases.append({
                    "words": curr,
                    "start": curr[0]["start"],
                    "end": curr[-1]["end"],
                    "keyword": p.get("keyword", 0),
                    "layout": p.get("layout", "standard"),
                })
                curr = []
            curr.append(w)
        if curr:
            phrases.append({
                "words": curr,
                "start": curr[0]["start"],
                "end": curr[-1]["end"],
                "keyword": p.get("keyword", 0),
                "layout": p.get("layout", "standard"),
            })

    cap = None
    if video_path and os.path.exists(video_path):
        try:
            import cv2
            cap = cv2.VideoCapture(video_path)
        except Exception:
            cap = None

    # Side punch compact offsets (to fit comfortably within open pocket)
    side_offsets_4 = [
        (-0.04 * width, -65 * unit),
        (-0.01 * width, -20 * unit),
        (-0.04 * width,  25 * unit),
        (-0.01 * width,  70 * unit),
    ]
    side_offsets_3 = [
        (-0.04 * width, -45 * unit),
        (-0.01 * width,   0.0),
        (-0.03 * width,  45 * unit),
    ]
    side_offsets_2 = [
        (-0.03 * width, -25 * unit),
        (-0.01 * width,  25 * unit),
    ]
    side_offsets_1 = [(0.0, 0.0)]

    def _get_scribble_path(s_type, word_w, word_fs):
        if s_type == "s-loop":
            return (f"M {-10 * unit:.2f},{word_fs * 0.85:.2f} "
                    f"C {word_w * 0.25:.2f},{word_fs * 1.15:.2f} {word_w * 0.35:.2f},{word_fs * 0.65:.2f} {word_w * 0.55:.2f},{word_fs * 0.90:.2f} "
                    f"S {word_w * 0.85:.2f},{word_fs * 1.10:.2f} {word_w + 12 * unit:.2f},{word_fs * 0.80:.2f}")
        elif s_type == "rollercoaster-dashed":
            return (f"M {-12 * unit:.2f},{word_fs * 0.90:.2f} "
                    f"Q {word_w * 0.20:.2f},{word_fs * 0.60:.2f} {word_w * 0.45:.2f},{word_fs * 1.05:.2f} "
                    f"T {word_w * 0.80:.2f},{word_fs * 0.75:.2f} T {word_w + 14 * unit:.2f},{word_fs * 0.95:.2f}")
        elif s_type == "spiral-wave":
            return (f"M {-15 * unit:.2f},{word_fs * 0.95:.2f} "
                    f"C {word_w * 0.30:.2f},{word_fs * 1.20:.2f} {word_w * 0.60:.2f},{word_fs * 0.50:.2f} {word_w * 0.80:.2f},{word_fs * 1.10:.2f} "
                    f"S {word_w + 15 * unit:.2f},{word_fs * 0.70:.2f} {word_w + 20 * unit:.2f},{word_fs * 0.90:.2f}")
        return None

    side_phrase_count = 0
    for phrase_idx, phrase in enumerate(phrases):
        source = phrase["words"]
        n_words = len(source)
        if n_words == 0:
            continue

        if _cutaway_covers_range(motion_cues, phrase["start"], phrase["end"]):
            continue
        seam = phrase.get("layout") == "seam"
        cue_conflict = _cue_covers_range(motion_cues, phrase["start"], phrase["end"])
        caption_side = None
        if not seam and not cue_conflict:
            for zone in side_punch_ranges or []:
                try:
                    if isinstance(zone, dict):
                        a = float(zone.get("start", 0))
                        b = float(zone.get("end", 0))
                        layout_val = str(zone.get("layout", zone.get("caption_side", ""))).lower()
                        if "left" in layout_val:
                            direction = "left"
                        elif "right" in layout_val or "side_punch" in layout_val:
                            direction = "right"
                        else:
                            continue
                    elif len(zone) >= 3:
                        a, b = float(zone[0]), float(zone[1])
                        dir_str = str(zone[2]).lower()
                        if "left" in dir_str:
                            direction = "left"
                        elif "right" in dir_str or "side_punch" in dir_str:
                            direction = "right"
                        else:
                            continue
                    else:
                        continue
                    p_mid = (phrase["start"] + phrase["end"]) / 2.0
                    if (a + 0.15) <= p_mid <= (b - 0.15):
                        caption_side = direction
                        break
                except (ValueError, TypeError, IndexError):
                    continue

        side = caption_side is not None
        if side:
            vertical_slot = "head" if (side_phrase_count % 2 == 0) else "shoulder"
            side_phrase_count += 1
        else:
            vertical_slot = "bottom"

        # Determine keyword emphasis index (1st or 2nd word, or keyword from story plan)
        raw_key = phrase.get("keyword", 0)
        if 0 <= raw_key < n_words:
            key_idx = raw_key
        else:
            key_idx = 1 if n_words >= 2 else 0

        # Multi-frame head & body collision avoidance
        head_margin = 75.0 * (width / 1080.0)
        pocket_left_start = width * 0.03
        fallback_head_left = width * 0.50

        if not seam:
            mid_sec = (phrase["start"] + phrase["end"]) / 2.0
            dyn_res = _evaluate_body_collision(
                cap, mid_sec, width, height, caption_side, alignment, is_multi_style=False, phrase_end=phrase["end"], vertical_slot=vertical_slot)
            if len(dyn_res) == 4:
                dyn_side, dyn_cx, dyn_cy, dyn_limit = dyn_res
            else:
                dyn_side, dyn_cx, dyn_cy = dyn_res
                dyn_limit = None

            if dyn_cx is not None and dyn_cy is not None:
                caption_side = dyn_side
                side = caption_side is not None
                center_x = dyn_cx
                center_y = dyn_cy
                head_left = (dyn_cx - dyn_limit / 2.0) if (dyn_limit is not None) else fallback_head_left
            else:
                if side:
                    head_pos = .32 if vertical_slot == "head" else .52
                    center_y = height * head_pos
                else:
                    bottom_pos = .78
                    center_y = height * {"top": .22, "middle": .50, "bottom": bottom_pos}.get(align_key, bottom_pos)
                center_x = width * ({"left": .24, "right": .76}.get(caption_side, .50))
                head_left = fallback_head_left
        else:
            center_x = width * 0.50
            center_y = height * 0.50
            dyn_limit = None
            head_left = fallback_head_left

        if cue_conflict:
            # The cue owns the upper band while it plays. The caption leaves the
            # head slot and drops to the subtitle band so the two never overlap.
            caption_side = None
            side = False
            vertical_slot = "bottom"
            center_x = width * 0.50

        safe_right_boundary = (center_x + dyn_limit / 2.0) if dyn_limit else (head_left - head_margin)
        available_w = max(100.0, safe_right_boundary - pocket_left_start)

        # 5 Viral Preset Variations from neon_scribble_demo.html
        preset_idx = phrase_idx % 5
        mid_words = max(1, n_words // 2)

        if preset_idx == 0:
            # Preset 0: Signature S-Ribbon ("s-loop")
            # Words: All Outfit bold white (#FFFFFF)
            p_variant = "s-loop"
            p_scribble_type = "s-loop"
            p_scribble_color = "#00F5D4"
            p_has_badge = False
            p_is_dashed = False
            word_styles = ["regular"] * n_words
            word_fonts = ["Outfit"] * n_words
            word_colors = ["#FFFFFF"] * n_words
            script_indices = set()
        elif preset_idx == 1:
            # Preset 1: Rollercoaster Dashed ("rollercoaster-dashed")
            # Regular words: Outfit bold white (#FFFFFF), 1 keyword: Caveat cyan (#00F5D4)
            p_variant = "rollercoaster-dashed"
            p_scribble_type = "rollercoaster-dashed"
            p_scribble_color = "#22C55E"
            p_has_badge = False
            p_is_dashed = True
            word_styles = ["script" if i == key_idx else "regular" for i in range(n_words)]
            word_fonts = ["Caveat" if i == key_idx else "Outfit" for i in range(n_words)]
            word_colors = ["#00F5D4" if i == key_idx else "#FFFFFF" for i in range(n_words)]
            script_indices = {key_idx}
        elif preset_idx == 2:
            # Preset 2: Spiral Wave + Badge ("spiral-wave")
            # Regular words: Outfit bold white (#FFFFFF), 1 keyword: Caveat green (#22C55E)
            p_variant = "spiral-wave"
            p_scribble_type = "spiral-wave"
            p_scribble_color = "#00F5D4"
            p_has_badge = True
            p_is_dashed = False
            word_styles = ["script" if i == key_idx else "regular" for i in range(n_words)]
            word_fonts = ["Caveat" if i == key_idx else "Outfit" for i in range(n_words)]
            word_colors = ["#22C55E" if i == key_idx else "#FFFFFF" for i in range(n_words)]
            script_indices = {key_idx}
        elif preset_idx == 3:
            # Preset 3: Inline Script Glow ("inline-glow")
            # Mix of Outfit white, Caveat cyan (#00F5D4), and Caveat green (#22C55E)
            p_variant = "inline-glow"
            p_scribble_type = None
            p_scribble_color = None
            p_has_badge = False
            p_is_dashed = False
            word_styles = ["regular"] * n_words
            word_fonts = ["Outfit"] * n_words
            word_colors = ["#FFFFFF"] * n_words
            script_indices = set()
            if n_words == 1:
                word_styles[0] = "script"
                word_fonts[0] = "Caveat"
                word_colors[0] = "#00F5D4"
                script_indices.add(0)
            elif n_words == 2:
                word_styles[0] = "regular"
                word_fonts[0] = "Outfit"
                word_colors[0] = "#FFFFFF"
                word_styles[1] = "script"
                word_fonts[1] = "Caveat"
                word_colors[1] = "#00F5D4"
                script_indices.add(1)
            else:
                k1 = key_idx
                k2 = (k1 + 1) if (k1 + 1 < n_words) else (k1 - 1)
                word_styles[k1] = "script"
                word_fonts[k1] = "Caveat"
                word_colors[k1] = "#00F5D4"
                word_styles[k2] = "script"
                word_fonts[k2] = "Caveat"
                word_colors[k2] = "#22C55E"
                script_indices.add(k1)
                script_indices.add(k2)
        else:
            # Preset 4: Multi-line Stack ("multiline-stack")
            # Two lines of text, Outfit bold white, key script word in Caveat cyan
            p_variant = "multiline-stack"
            p_scribble_type = None
            p_scribble_color = None
            p_has_badge = False
            p_is_dashed = False
            k_script = key_idx
            word_styles = ["script" if i == k_script else "regular" for i in range(n_words)]
            word_fonts = ["Caveat" if i == k_script else "Outfit" for i in range(n_words)]
            word_colors = ["#00F5D4" if i == k_script else "#FFFFFF" for i in range(n_words)]
            script_indices = {k_script}

        text = [w["text"].upper() if uppercase else w["text"] for w in source]
        sizes = [int(round(fs * 1.25)) if i in script_indices else int(round(fs)) for i in range(n_words)]
        gap = max(24.0 * unit, fs * 0.30)

        # Layout rows
        if side:
            # Side punch: stack words vertically so they fit inside pocket
            if n_words == 1:
                offsets = side_offsets_1
            elif n_words == 2:
                offsets = side_offsets_2
            elif n_words == 3:
                offsets = side_offsets_3
            else:
                offsets = side_offsets_4

            words = []
            for i, word in enumerate(source):
                dx, dy = offsets[i % len(offsets)]
                x = center_x + dx
                y = center_y + dy

                word_text = text[i]
                w_font = word_fonts[i]
                raw_w = max(10.0, _glyph_width(word_text, w_font, sizes[i]))

                # Auto-fit word scaling so long phrases scale down slightly without colliding with face
                if caption_side == "left" and raw_w > available_w * 0.92:
                    fit = (available_w * 0.92) / raw_w
                    word_fs = sizes[i] * fit
                    word_w = raw_w * fit
                elif caption_side == "right" and dyn_limit and raw_w > dyn_limit * 0.92:
                    fit = (dyn_limit * 0.92) / raw_w
                    word_fs = sizes[i] * fit
                    word_w = raw_w * fit
                else:
                    word_fs = sizes[i]
                    word_w = raw_w

                if caption_side == "left":
                    if x + word_w / 2.0 > safe_right_boundary:
                        x = safe_right_boundary - word_w / 2.0
                    if x - word_w / 2.0 < pocket_left_start:
                        x = pocket_left_start + word_w / 2.0
                    if x + word_w / 2.0 > safe_right_boundary:
                        x = safe_right_boundary - word_w / 2.0
                elif caption_side == "right":
                    safe_left_boundary = (center_x - dyn_limit / 2.0) if dyn_limit else (center_x - width * 0.15)
                    if x - word_w / 2.0 < safe_left_boundary:
                        x = safe_left_boundary + word_w / 2.0
                    if x + word_w / 2.0 > width * 0.97:
                        x = width * 0.97 - word_w / 2.0

                y = max(height * 0.08, min(height * 0.90, y))

                emphasis = (i in script_indices) or (preset_idx == 0 and i == 0)
                col = word_colors[i]
                s_type = p_scribble_type if (p_scribble_type and (emphasis or i == 0)) else None
                s_path = _get_scribble_path(s_type, word_w, word_fs) if s_type else None
                if side:
                    line_idx = (i // 2) if n_words > 2 else i
                else:
                    line_idx = (0 if i < mid_words else 1) if preset_idx == 4 else 0

                words.append({
                    "text": word_text,
                    "startMs": round(word["start"] * 1000),
                    "endMs": round(phrase["end"] * 1000),
                    "x": round(x, 3),
                    "y": round(y, 3),
                    "width": round(word_w, 3),
                    "fontSize": int(round(word_fs)),
                    "color": col,
                    "font": w_font,
                    "styleVariant": word_styles[i],
                    "lineIndex": line_idx,
                    "borderColor": border_color,
                    "borderWidth": round(bw, 3),
                    "shadow": round(4.0 * unit, 3),
                    "shadowColor": "#000000",
                    "rotation": -2 if (word_styles[i] == "script") else 0,
                    "decoration": "scribble" if s_type else "none",
                    "emphasis": emphasis,
                    "scriptStyle": word_styles[i],
                    "scribbleType": s_type,
                    "scribblePath": s_path,
                    "scribbleColor": p_scribble_color if s_type else None,
                })
        else:
            # Centered layout: 1 row or 2 rows with auto-fit scaling
            row_limit = width * 0.80
            w_fonts = word_fonts
            w_list = [_glyph_width(text[i], w_fonts[i], sizes[i]) for i in range(n_words)]
            est_total = sum(w_list) + gap * max(0, n_words - 1)

            if preset_idx == 4 and n_words >= 2:
                rows = [list(range(mid_words)), list(range(mid_words, n_words))]
            elif est_total > row_limit and n_words >= 3:
                mid_split = 2 if n_words == 4 else 1
                rows = [list(range(mid_split)), list(range(mid_split, n_words))]
            else:
                rows = [list(range(n_words))]

            row_data = []
            row_heights = []
            for r in rows:
                rw_list = [w_list[i] for i in r]
                fit = min(1.0, row_limit / max(1.0, sum(rw_list) + gap * max(0, len(r) - 1)))
                scaled_w = [w * fit for w in rw_list]
                act_gap = gap * fit
                tot_w = sum(scaled_w) + act_gap * max(0, len(r) - 1)
                rh = max((sizes[i] * fit for i in r), default=fs)
                row_data.append({
                    "row": r,
                    "fit": fit,
                    "widths": scaled_w,
                    "gap": act_gap,
                    "total": tot_w,
                    "height": rh,
                })
                row_heights.append(rh)

            line_gap = max(28.0 * unit, fs * 0.40)
            total_block_h = sum(row_heights) + line_gap * max(0, len(rows) - 1)

            if cue_conflict:
                center_y = _caption_band_center(center_y, total_block_h, height)

            safe_top = height * 0.08
            safe_bottom = height * 0.88
            bounded_center_y = center_y
            if bounded_center_y - total_block_h / 2.0 < safe_top:
                bounded_center_y = safe_top + total_block_h / 2.0
            if bounded_center_y + total_block_h / 2.0 > safe_bottom:
                bounded_center_y = safe_bottom - total_block_h / 2.0

            curr_y = bounded_center_y - total_block_h / 2.0
            words = []
            for row_idx, rd in enumerate(row_data):
                r = rd["row"]
                widths = rd["widths"]
                fit = rd["fit"]
                act_gap = rd["gap"]
                tot_w = rd["total"]
                cy = curr_y + rd["height"] / 2.0
                curr_y += rd["height"] + line_gap

                left = center_x - tot_w / 2.0
                margin_l = width * 0.05
                margin_r = width * 0.95
                if left + tot_w > margin_r:
                    left = margin_r - tot_w
                if left < margin_l:
                    left = margin_l

                for i, word_w in zip(r, widths):
                    word = source[i]
                    word_text = text[i]
                    w_font = w_fonts[i]
                    word_fs = sizes[i] * fit

                    emphasis = (i in script_indices) or (preset_idx == 0 and i == 0)
                    col = word_colors[i]
                    s_type = p_scribble_type if (p_scribble_type and (emphasis or i == 0)) else None
                    s_path = _get_scribble_path(s_type, word_w, word_fs) if s_type else None
                    line_idx = row_idx

                    words.append({
                        "text": word_text,
                        "startMs": round(word["start"] * 1000),
                        "endMs": round(phrase["end"] * 1000),
                        "x": round(left + word_w / 2.0, 3),
                        "y": round(cy, 3),
                        "width": round(word_w, 3),
                        "fontSize": int(round(word_fs)),
                        "color": col,
                        "font": w_font,
                        "styleVariant": word_styles[i],
                        "lineIndex": line_idx,
                        "borderColor": border_color,
                        "borderWidth": round(bw, 3),
                        "shadow": round(4.0 * unit, 3),
                        "shadowColor": "#000000",
                        "rotation": -2 if (word_styles[i] == "script") else 0,
                        "decoration": "scribble" if s_type else "none",
                        "emphasis": emphasis,
                        "scriptStyle": word_styles[i],
                        "scribbleType": s_type,
                        "scribblePath": s_path,
                        "scribbleColor": p_scribble_color if s_type else None,
                    })
                    left += word_w + act_gap

        plan["phrases"].append({
            "startMs": round(phrase["start"] * 1000),
            "endMs": round(phrase["end"] * 1000),
            "variant": p_variant,
            "scribbleType": p_scribble_type,
            "scribbleColor": p_scribble_color,
            "hasBadge": p_has_badge,
            "isDashed": p_is_dashed,
            "captionSide": caption_side,
            "verticalSlot": vertical_slot,
            "words": words,
        })

    if cap is not None:
        try:
            cap.release()
        except Exception:
            pass

    return _enforce_no_caption_collision(plan)


def render_neon_scribble(plan, video_path, output_path, timeout=1800, hook_config=None, motion_cues=None):
    """Render the neon scribble dynamic plan via Remotion service.

    Sends render request to Remotion service (http://127.0.0.1:3100/render)
    using composition ShortVideo with dynamicPlan = plan.
    Returns True if render succeeds, False otherwise.
    """
    from urllib.parse import quote
    from urllib.request import Request, urlopen
    import time

    try:
        probe = subprocess.run(
            ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
             "stream=width,height,avg_frame_rate,duration", "-of", "json", video_path],
            capture_output=True, text=True, check=True, timeout=30)
        stream = json.loads(probe.stdout)["streams"][0]
        rate_num, rate_den = map(int, stream["avg_frame_rate"].split("/"))
        fps = rate_num / rate_den
        duration = float(stream.get("duration") or 0)
        if duration <= 0:
            duration_probe = subprocess.run(
                ["ffprobe", "-v", "error", "-show_entries", "format=duration",
                 "-of", "default=nw=1:nk=1", video_path],
                capture_output=True, text=True, check=True, timeout=30)
            duration = float(duration_probe.stdout.strip())

        service = os.environ.get(
            "RENDER_SERVICE_URL",
            "http://renderer:3100" if os.path.exists("/.dockerenv") else "http://127.0.0.1:3100",
        ).rstrip("/")
        job_id = os.path.basename(os.path.dirname(video_path))
        video_url = f"{service}/output/{quote(job_id)}/{quote(os.path.basename(video_path))}"
        payload = {
            "jobId": job_id,
            "clipIndex": _extract_clip_index(video_path),
            "concurrency": os.environ.get("REMOTION_CONCURRENCY", "100%"),
            "props": {
                "videoUrl": video_url,
                "durationInFrames": max(1, round(duration * fps)),
                "fps": fps,
                "width": int(stream["width"]),
                "height": int(stream["height"]),
                "subtitles": {
                    "dynamicPlan": plan,
                    "captions": [],
                    "position": "bottom",
                    "style": {
                        "fontFamily": plan.get("fontFamily", "Outfit"),
                        "fontSize": plan.get("fontSize", 84),
                        "fontColor": plan.get("fontColor", "#FFFFFF"),
                        "highlightColor": plan.get("highlightColor", "#00F5D4"),
                        "borderColor": plan.get("borderColor", "#000000"),
                        "borderWidth": plan.get("borderWidth", 4),
                        "bgColor": "#000000",
                        "bgOpacity": 0,
                        "animation": "pop",
                    },
                },
                "hook": _format_remotion_hook(hook_config, video_path=video_path, height=int(stream["height"])),
                "effects": None,
            },
        }
        payload = _apply_motion_cues(payload, motion_cues)
        request = Request(f"{service}/render", data=json.dumps(payload).encode(),
                          headers={"Content-Type": "application/json"}, method="POST")
        with urlopen(request, timeout=30) as response:
            render_id = json.load(response)["renderId"]

        clip_idx = _extract_clip_index(video_path)
        deadline = time.monotonic() + timeout
        last_reported_pct = -1
        while time.monotonic() < deadline:
            with urlopen(f"{service}/render/{quote(render_id)}", timeout=30) as response:
                status = json.load(response)
            pct = status.get("progress")
            if pct is not None and pct > last_reported_pct and (pct - last_reported_pct >= 10 or pct == 100):
                print(f"   ⏳ Remotion clip {clip_idx + 1} progress: {pct}%", flush=True)
                last_reported_pct = pct
            if status["status"] == "done":
                out_url = status.get("outputUrl") or ""
                if os.path.isabs(out_url) and os.path.exists(out_url):
                    rendered = out_url
                else:
                    rendered = os.path.join(os.path.dirname(output_path),
                                            os.path.basename(out_url))
                if os.path.exists(rendered):
                    os.replace(rendered, output_path)
                    return True
            if status["status"] == "error":
                err_msg = status.get("error")
                print(f"[neon_scribble] Remotion render error: {err_msg}")
                return False
            time.sleep(.5)
        return False
    except Exception as e:
        print(f"[neon_scribble] Remotion render failed: {e}")
        return False


def write_dynamic_ass(plan, output_path):
    if not plan["phrases"]:
        return False
    unit = min(plan["width"] / 1080, plan["height"] / 1920)
    header = (
        f"[Script Info]\nScriptType: v4.00+\nPlayResX: {plan['width']}\nPlayResY: {plan['height']}\n"
        "WrapStyle: 2\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\n"
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n"
        f"Style: Default,{plan['fontFamily']},60,&H00FFFFFF,&H00FFFFFF,&H00201316,&HFF000000,-1,0,0,0,100,100,0,0,1,0,0,5,0,0,0,1\n\n"
        "[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n")
    events = []

    def event(word, tags, text, layer=None):
        start, end = word["startMs"] / 1000, word["endMs"] / 1000
        if end - start >= .01:
            layer = word.get("layer", 1) if layer is None else layer
            events.append(f"Dialogue: {layer},{_ass_time(start)},{_ass_time(end)},Default,,0,0,0,,{{{tags}}}{text}")

    is_multi_style = (plan.get("styleMode") == "multi_style")
    is_cinematic = (plan.get("styleMode") == "cinematic_split")
    is_beveled = (plan.get("styleMode") == "beveled_cutout")
    is_slime_drip = (plan.get("styleMode") == "slime_drip")
    is_neon_scribble = (plan.get("styleMode") == "neon_scribble")

    for phrase in plan["phrases"]:
        phrase_variant = phrase.get("variant", "stack")
        for word in phrase["words"]:
            x, y, fs = word["x"], word["y"], word["fontSize"]
            duration = word["endMs"] - word["startMs"]
            entrance, fade = max(1, min(160, duration // 2)), max(0, min(70, duration // 4))

            if is_slime_drip:
                w_font = word.get("font", plan.get("fontFamily", "Rubik Wet Paint"))
                w_color = word.get("color", "#FB740C")
                w_border_color = word.get("borderColor", plan.get("borderColor", "#000000"))
                w_border_width = word.get("borderWidth", 8.0 * unit)
                w_shadow = word.get("shadow", 6.0 * unit)
                w_shadow_color = word.get("shadowColor", "#413C56")
                w_rot = word.get("rotation", 0)
                is_hero = word.get("emphasis", False)
                pop_tag = f"\\fscx92\\fscy92\\t(0,{entrance},0.5,\\fscx108\\fscy108)" if is_hero else "\\fscx100\\fscy100"
                tags = (f"\\an5\\move({x:.3f},{y+12*unit:.3f},{x:.3f},{y:.3f},0,{entrance})"
                        f"\\fn{w_font}\\b1\\fs{fs:.3f}\\frz{-w_rot}\\1c{_hex_to_ass_inline_color(w_color)}"
                        f"\\3c{_hex_to_ass_inline_color(w_border_color)}\\bord{w_border_width:.3f}"
                        f"\\shad{w_shadow:.3f}\\4c{_hex_to_ass_inline_color(w_shadow_color)}"
                        f"{pop_tag}\\fad(0,{fade})")
                event(word, tags, _escape_ass_text(word["text"]))

            elif is_neon_scribble:
                w_font = word.get("font", plan.get("fontFamily", "Outfit"))
                w_color = word.get("color", "#FFFFFF")
                w_border_color = word.get("borderColor", plan.get("borderColor", "#000000"))
                w_border_width = word.get("borderWidth", 4.0 * unit)
                w_shadow = word.get("shadow", 3.0 * unit)
                w_shadow_color = word.get("shadowColor", "#000000")
                w_rot = word.get("rotation", 0)
                is_hero = word.get("emphasis", False)
                ws = word.get("styleVariant", "regular")

                glow_tag = "\\blur1.8" if is_hero else "\\blur0.6"
                pop_tag = f"\\fscx95\\fscy95\\t(0,{entrance},0.5,\\fscx108\\fscy108)" if is_hero else "\\fscx100\\fscy100"
                font_tag = f"\\fn{w_font}\\b1" if ws != "script" else f"\\fn{w_font}\\i1"

                tags = (f"\\an5\\move({x:.3f},{y+10*unit:.3f},{x:.3f},{y:.3f},0,{entrance})"
                        f"{font_tag}\\fs{fs:.3f}\\frz{-w_rot}\\1c{_hex_to_ass_inline_color(w_color)}"
                        f"\\3c{_hex_to_ass_inline_color(w_border_color)}\\bord{w_border_width:.3f}"
                        f"\\shad{w_shadow:.3f}\\4c{_hex_to_ass_inline_color(w_shadow_color)}"
                        f"{pop_tag}{glow_tag}\\fad(0,{fade})")
                event(word, tags, _escape_ass_text(word["text"]))

                if is_hero and word.get("scribbleType"):
                    length = word["width"] + 16 * unit
                    sc_color = word.get("scribbleColor", "#00F5D4")
                    wave = (f"m 0 0 "
                            f"c {length*0.25:.2f} {6*unit:.2f} {length*0.35:.2f} {-4*unit:.2f} {length*0.55:.2f} {2*unit:.2f} "
                            f"s {length*0.85:.2f} {6*unit:.2f} {length:.2f} 0 "
                            f"l {length:.2f} {3*unit:.2f} "
                            f"c {length*0.85:.2f} {9*unit:.2f} {length*0.55:.2f} {5*unit:.2f} {length*0.35:.2f} {-1*unit:.2f} "
                            f"s {length*0.25:.2f} {9*unit:.2f} 0 {3*unit:.2f}")
                    event(word, f"\\an7\\pos({x-length/2:.3f},{y+fs*0.52:.3f})\\p1\\bord{1.5*unit:.2f}"
                          f"\\3c{_hex_to_ass_inline_color(sc_color)}\\1c{_hex_to_ass_inline_color(sc_color)}"
                          f"\\blur1.5\\fad(0,{fade})", wave, 0)

            elif is_beveled:
                w_font = word.get("font", plan.get("fontFamily", "Jolly Lodger"))
                w_color = word.get("color", "#FF9D00")
                w_border_color = word.get("borderColor", plan.get("borderColor", "#1A0500"))
                w_border_width = word.get("borderWidth", 8.0 * unit)
                w_shadow = word.get("shadow", 6.0 * unit)
                w_shadow_color = word.get("shadowColor", "#000000")
                w_rot = word.get("rotation", 0)
                is_hero = word.get("emphasis", False)
                pop_tag = f"\\fscx92\\fscy92\\t(0,{entrance},0.5,\\fscx108\\fscy108)" if is_hero else "\\fscx100\\fscy100"
                tags = (f"\\an5\\move({x:.3f},{y+12*unit:.3f},{x:.3f},{y:.3f},0,{entrance})"
                        f"\\fn{w_font}\\fs{fs:.3f}\\frz{-w_rot}\\1c{_hex_to_ass_inline_color(w_color)}"
                        f"\\3c{_hex_to_ass_inline_color(w_border_color)}\\bord{w_border_width:.3f}"
                        f"\\shad{w_shadow:.3f}\\4c{_hex_to_ass_inline_color(w_shadow_color)}"
                        f"{pop_tag}\\fad(0,{fade})")
                event(word, tags, _escape_ass_text(word["text"].lower()))

            elif is_cinematic:
                ws = word.get("styleVariant") or word.get("scriptStyle") or "regular"
                w_color = word.get("color", "#FFFFFF")
                w_border_color = word.get("borderColor", plan.get("borderColor", "#000000"))
                w_border_width = word.get("borderWidth", 4.5 * unit)
                w_shadow = word.get("shadow", 3.0 * unit)
                w_shadow_color = word.get("shadowColor", "#000000")
                is_hero = word.get("emphasis", False)

                if ws == "script":
                    font_tags = "\\fnDancing Script\\i1"
                    pop_tag = f"\\fscx92\\fscy92\\t(0,{entrance},0.5,\\fscx108\\fscy108)" if is_hero else "\\fscx100\\fscy100"
                    glow_tag = "\\blur1.2"
                elif ws == "spaced":
                    fsp_val = round(fs * 0.22, 1)
                    font_tags = f"\\fnCourier New\\fsp{fsp_val}"
                    pop_tag = f"\\fscx96\\fscy96\\t(0,{entrance},0.5,\\fscx104\\fscy104)" if is_hero else "\\fscx100\\fscy100"
                    glow_tag = ""
                else:
                    font_tags = "\\fnInter"
                    pop_tag = f"\\fscx96\\fscy96\\t(0,{entrance},0.5,\\fscx106\\fscy106)" if is_hero else "\\fscx100\\fscy100"
                    glow_tag = ""

                tags = (f"\\an5\\move({x:.3f},{y+10*unit:.3f},{x:.3f},{y:.3f},0,{entrance})"
                        f"{font_tags}\\fs{fs:.3f}\\1c{_hex_to_ass_inline_color(w_color)}"
                        f"\\3c{_hex_to_ass_inline_color(w_border_color)}\\bord{w_border_width:.3f}"
                        f"\\shad{w_shadow:.3f}\\4c{_hex_to_ass_inline_color(w_shadow_color)}"
                        f"{pop_tag}{glow_tag}\\fad(0,{fade})")
                event(word, tags, _escape_ass_text(word["text"]))

            elif is_multi_style:
                w_variant = word.get("styleVariant", phrase_variant)
                w_font = word.get("font", plan["fontFamily"])
                w_color = word.get("color", "#FFFFFF")
                w_border_color = word.get("borderColor", "#000000")
                w_border_width = word.get("borderWidth", 3.0 * unit)
                w_shadow = word.get("shadow", 2.0 * unit)
                w_shadow_color = word.get("shadowColor", "#000000")
                w_rot = word.get("rotation", 0)
                is_hero = word.get("emphasis", False)

                if w_variant == "beast":
                    pop_tag = f"\\fscx95\\fscy95\\t(0,{entrance},0.5,\\fscx114\\fscy114)" if is_hero else "\\fscx100\\fscy100"
                    tags = (f"\\an5\\move({x:.3f},{y+10*unit:.3f},{x:.3f},{y:.3f},0,{entrance})"
                            f"\\fn{w_font}\\fs{fs:.3f}\\1c{_hex_to_ass_inline_color(w_color)}"
                            f"\\3c{_hex_to_ass_inline_color(w_border_color)}\\bord{w_border_width:.3f}"
                            f"\\shad{w_shadow:.3f}\\4c{_hex_to_ass_inline_color(w_shadow_color)}"
                            f"{pop_tag}\\fad(0,{fade})")
                    event(word, tags, _escape_ass_text(word["text"]))

                elif w_variant == "extrude_3d":
                    glow_tag = "\\blur1.2" if is_hero else ""
                    pop_tag = f"\\fscx96\\fscy96\\t(0,{entrance},0.5,\\fscx110\\fscy110)" if is_hero else "\\fscx100\\fscy100"
                    tags = (f"\\an5\\move({x:.3f},{y+10*unit:.3f},{x:.3f},{y:.3f},0,{entrance})"
                            f"\\fn{w_font}\\fs{fs:.3f}\\1c{_hex_to_ass_inline_color(w_color)}"
                            f"\\3c{_hex_to_ass_inline_color(w_border_color)}\\bord{w_border_width:.3f}"
                            f"\\shad{w_shadow:.3f}\\4c{_hex_to_ass_inline_color(w_shadow_color)}"
                            f"{pop_tag}{glow_tag}\\fad(0,{fade})")
                    event(word, tags, _escape_ass_text(word["text"]))

                elif w_variant == "comic":
                    tags = (f"\\an5\\move({x:.3f},{y+10*unit:.3f},{x:.3f},{y:.3f},0,{entrance})"
                            f"\\fn{w_font}\\fs{fs:.3f}\\1c{_hex_to_ass_inline_color(w_color)}"
                            f"\\3c{_hex_to_ass_inline_color(w_border_color)}\\bord{w_border_width:.3f}"
                            f"\\shad{w_shadow:.3f}\\4c{_hex_to_ass_inline_color(w_shadow_color)}"
                            f"\\fad(0,{fade})")
                    event(word, tags, _escape_ass_text(word["text"]))

                elif w_variant == "wipe":
                    pop_tag = f"\\fscx95\\fscy95\\t(0,{entrance},0.5,\\fscx110\\fscy110)" if is_hero else "\\fscx100\\fscy100"
                    tags = (f"\\an5\\move({x:.3f},{y+10*unit:.3f},{x:.3f},{y:.3f},0,{entrance})"
                            f"\\frz{w_rot}\\fn{w_font}\\fs{fs:.3f}\\1c{_hex_to_ass_inline_color(w_color)}"
                            f"\\3c{_hex_to_ass_inline_color(w_border_color)}\\bord{w_border_width:.3f}"
                            f"\\shad{w_shadow:.3f}\\4c{_hex_to_ass_inline_color(w_shadow_color)}"
                            f"{pop_tag}\\fad(0,{fade})")
                    event(word, tags, _escape_ass_text(word["text"]))

                elif w_variant == "arc":
                    pop_tag = f"\\fscx95\\fscy95\\t(0,{entrance},0.5,\\fscx112\\fscy112)" if is_hero else "\\fscx100\\fscy100"
                    tags = (f"\\an5\\move({x:.3f},{y+10*unit:.3f},{x:.3f},{y:.3f},0,{entrance})"
                            f"\\frz{w_rot}\\fn{w_font}\\fs{fs:.3f}\\1c{_hex_to_ass_inline_color(w_color)}"
                            f"\\3c{_hex_to_ass_inline_color(w_border_color)}\\bord{w_border_width:.3f}"
                            f"\\shad{w_shadow:.3f}\\4c{_hex_to_ass_inline_color(w_shadow_color)}"
                            f"{pop_tag}\\fad(0,{fade})")
                    event(word, tags, _escape_ass_text(word["text"]))

                elif w_variant == "glitch":
                    tags = (f"\\an5\\move({x:.3f},{y+10*unit:.3f},{x:.3f},{y:.3f},0,{entrance})"
                            f"\\i1\\frz{w_rot}\\fn{w_font}\\fs{fs:.3f}\\1c{_hex_to_ass_inline_color(w_color)}"
                            f"\\3c{_hex_to_ass_inline_color(w_border_color)}\\bord{w_border_width:.3f}"
                            f"\\shad{w_shadow:.3f}\\4c{_hex_to_ass_inline_color(w_shadow_color)}"
                            f"\\fad(0,{fade})")
                    event(word, tags, _escape_ass_text(word["text"]))

                else:
                    tags = (f"\\an5\\move({x:.3f},{y+12*unit:.3f},{x:.3f},{y:.3f},0,{entrance})"
                            f"\\frz{w_rot}\\fn{w_font}\\fs{fs:.3f}\\1c{_hex_to_ass_inline_color(w_color)}"
                            f"\\3c{_hex_to_ass_inline_color(w_border_color)}\\bord{w_border_width:.3f}"
                            f"\\shad{w_shadow:.3f}\\4c{_hex_to_ass_inline_color(w_shadow_color)}"
                            f"\\fad(0,{fade})")
                    event(word, tags, _escape_ass_text(word["text"]))

            else:
                flicker_end = max(3, min(90, duration // 2))
                flicker_up = max(1, round(flicker_end * .28))
                flicker_dip = max(flicker_up + 1, round(flicker_end * .62))
                flicker = (f"\\alpha&H70&\\t(0,{flicker_up},\\alpha&H00&)"
                           f"\\t({flicker_up},{flicker_dip},\\alpha&H38&)"
                           f"\\t({flicker_dip},{flicker_end},\\alpha&H00&)")
                scribble_flicker = (f"\\3a&H70&\\t(0,{flicker_up},\\3a&H00&)"
                                    f"\\t({flicker_up},{flicker_dip},\\3a&H38&)"
                                    f"\\t({flicker_dip},{flicker_end},\\3a&H00&)")
                badge = word["decoration"] == "badge"
                if badge or plan["backgroundOpacity"] > 0:
                    bw, bh = word["width"] + 18 * unit, fs * 1.15
                    bg = word["color"] if badge else plan["background"]
                    alpha = 0 if badge else round(255 * (1 - plan["backgroundOpacity"]))
                    event(word, f"\\an7\\pos({x-bw/2:.3f},{y-bh/2:.3f})\\p1\\bord0\\shad0"
                          f"\\1c{_hex_to_ass_inline_color(bg)}\\1a&H{alpha:02X}&\\fad(0,{fade})",
                          f"m 0 0 l {bw:.3f} 0 {bw:.3f} {bh:.3f} 0 {bh:.3f}", 0)
                if word["decoration"] == "scribble":
                    sw, sh = word["width"] + 56 * unit, fs * 1.35
                    left, top = x - sw / 2, y - sh / 2
                    oval = (
                        f"m {5*unit:.3f} {sh*.55:.3f} "
                        f"b {-4*unit:.3f} {sh*.16:.3f} {sw*.18:.3f} {-3*unit:.3f} {sw*.49:.3f} {2*unit:.3f} "
                        f"b {sw*.82:.3f} {-2*unit:.3f} {sw+5*unit:.3f} {sh*.18:.3f} {sw-3*unit:.3f} {sh*.53:.3f} "
                        f"b {sw+2*unit:.3f} {sh*.84:.3f} {sw*.77:.3f} {sh+3*unit:.3f} {sw*.47:.3f} {sh-2*unit:.3f} "
                        f"b {sw*.16:.3f} {sh+2*unit:.3f} {-3*unit:.3f} {sh*.82:.3f} {5*unit:.3f} {sh*.55:.3f} "
                        f"m {sw*.14:.3f} {6*unit:.3f} l {sw*.82:.3f} {-2*unit:.3f}")
                    event(word, f"\\an7\\pos({left:.3f},{top:.3f})\\p1\\1a&HFF&\\3a&H00&"
                          f"\\3c&H00FFFFFF&\\bord{3.5*unit:.3f}\\shad0\\blur0.5{scribble_flicker}\\fad(0,{fade})",
                          oval, 0)
                fill = "#161320" if badge else word["color"]
                outline = 0 if badge else plan["borderWidth"]
                glow = "\\blur1.2" if word["emphasis"] and not badge else ""
                tags = (f"\\an5\\move({x:.3f},{y+12*unit:.3f},{x:.3f},{y:.3f},0,{entrance})"
                        f"\\fn{word.get('font', plan['fontFamily'])}\\fs{fs:.3f}\\frz{-word['rotation']}\\1c{_hex_to_ass_inline_color(fill)}"
                        f"\\3c{_hex_to_ass_inline_color(plan['borderColor'])}\\bord{outline:.3f}"
                        f"\\fscx94\\fscy94\\t(0,{entrance},0.5,\\fscx100\\fscy100)"
                        f"{flicker}{glow}\\fad(0,{fade})")
                event(word, tags, _escape_ass_text(word["text"]))
                if word["decoration"] == "underline":
                    length = word["width"]
                    event(word, f"\\an7\\pos({x-length/2:.3f},{y+fs*.56:.3f})\\p1\\bord0"
                          f"\\1c{_hex_to_ass_inline_color(word['color'])}\\fad(0,{fade})",
                          f"m 0 0 l {length:.3f} 0 {length:.3f} {4*unit:.3f} 0 {4*unit:.3f}", 0)
    if not events:
        return False
    with open(output_path, "w", encoding="utf-8-sig") as handle:
        handle.write(header + "\n".join(events) + "\n")
    return True


_EMPHASIS_STOPWORDS = {
    "dan", "yang", "di", "ke", "dari", "ini", "itu", "the", "and", "of", "to", "in",
    "a", "an", "for", "on", "with", "is", "are", "was", "were", "be", "as", "it",
}


def _pick_emphasis_index(words):
    texts = [str(w.get("text") or "").strip() for w in words]
    for idx, text in enumerate(texts):
        if any(ch.isdigit() for ch in text):
            return idx
    best_idx, best_len = 0, -1
    for idx, text in enumerate(texts):
        clean = "".join(ch for ch in text.lower() if ch.isalnum())
        if not clean or clean in _EMPHASIS_STOPWORDS:
            continue
        if len(clean) > best_len:
            best_len = len(clean)
            best_idx = idx
    return best_idx


def _side_direction_for_phrase(phrase, side_punch_ranges):
    midpoint = (phrase["start"] + phrase["end"]) / 2.0
    for zone in side_punch_ranges or []:
        try:
            if isinstance(zone, dict):
                a = float(zone.get("start", 0))
                b = float(zone.get("end", 0))
                direction = str(zone.get("layout") or zone.get("caption_side") or "").lower()
            elif len(zone) >= 2:
                a, b = float(zone[0]), float(zone[1])
                direction = str(zone[2]).lower() if len(zone) > 2 else ""
            else:
                continue
            if a <= midpoint <= b:
                if "left" in direction:
                    return "left"
                if "right" in direction or "side_punch" in direction:
                    return "right"
        except (ValueError, TypeError, IndexError):
            continue
    return None


def _build_sync_word_plan(
    transcript, clip_start, clip_end, *, effect, width=1080, height=1920,
    alignment="bottom", fontsize=52, font_name="Space Grotesk",
    font_color="#FFFFFF", highlight_color="#38BDF8", border_color="#000000",
    border_width=2, uppercase=False, bg_color="#000000", bg_opacity=0.0,
    split_ranges=None, side_punch_ranges=None, motion_cues=None, video_path=None, **kwargs,
):
    width, height = max(1, int(width)), max(1, int(height))
    unit = min(width / 1080.0, height / 1920.0)
    is_split = effect == "split_contrast"
    max_words = 4 if is_split else 3
    max_span = 1.8 if is_split else 1.4
    base_fs = _clamp_number(fontsize, 20, 120, 52 if is_split else 50) * unit

    plan = {
        "width": width,
        "height": height,
        "fontFamily": _sanitize_font_name(font_name),
        "borderColor": border_color,
        "borderWidth": _clamp_number(border_width, 0, 12, 2) * unit,
        "background": bg_color,
        "backgroundOpacity": _clamp_number(bg_opacity, 0, 1, 0),
        "styleMode": effect,
        "fontColor": font_color,
        "highlightColor": highlight_color,
        "phrases": [],
    }

    grouped = []
    for p in build_story_plan(transcript, clip_start, clip_end, split_ranges):
        src = p.get("words", [])
        if not src:
            continue
        if _cutaway_covers_range(motion_cues, p.get("start", 0), p.get("end", 0)):
            continue
        current = []
        for word in src:
            if current and (
                len(current) >= max_words
                or (word.get("end", 0) - current[0].get("start", 0)) > max_span
            ):
                grouped.append({
                    "words": current,
                    "start": current[0]["start"],
                    "end": current[-1]["end"],
                    "layout": p.get("layout", "standard"),
                })
                current = []
            current.append(word)
        if current:
            grouped.append({
                "words": current,
                "start": current[0]["start"],
                "end": current[-1]["end"],
                "layout": p.get("layout", "standard"),
            })

    align_key = str(alignment or "bottom").lower()
    base_y_ratio = 0.24 if align_key == "top" else (0.48 if align_key == "middle" else 0.76)
    gap = 14.0 * unit
    line_gap = base_fs * 0.26
    head_margin = 75.0 * (width / 1080.0)

    cap = None
    if video_path and os.path.exists(video_path):
        try:
            import cv2
            cap = cv2.VideoCapture(video_path)
        except Exception:
            cap = None

    try:
        side_phrase_count = 0
        for phrase in grouped:
            source = phrase["words"]
            n_words = len(source)
            if n_words == 0:
                continue
            seam = phrase.get("layout") == "seam"
            cue_conflict = _cue_covers_range(motion_cues, phrase["start"], phrase["end"])
            side = None if (seam or cue_conflict) else _side_direction_for_phrase(phrase, side_punch_ranges)
            vertical_slot = "bottom"
            dyn_cx = None
            dyn_cy = None
            dyn_limit = None

            if not seam:
                if side:
                    vertical_slot = "head" if (side_phrase_count % 2 == 0) else "shoulder"
                    side_phrase_count += 1
                mid_sec = (phrase["start"] + phrase["end"]) / 2.0
                dyn_res = _evaluate_body_collision(
                    cap, mid_sec, width, height, side, alignment, False,
                    phrase_end=phrase["end"], vertical_slot=vertical_slot,
                )
                if len(dyn_res) == 4:
                    dyn_side, dyn_cx, dyn_cy, dyn_limit = dyn_res
                else:
                    dyn_side, dyn_cx, dyn_cy = dyn_res
                if dyn_cx is not None and dyn_cy is not None:
                    side = dyn_side
                    if side is None:
                        vertical_slot = "bottom"

            if cue_conflict:
                side = None
                vertical_slot = "bottom"
                dyn_cx = width * 0.50

            emphasis_idx = _pick_emphasis_index(source)
            text_list = [
                str(w.get("text") or "").upper() if uppercase else str(w.get("text") or "")
                for w in source
            ]
            sizes = [base_fs] * n_words
            widths_est = [_glyph_width(t, font_name, base_fs) for t in text_list]

            if side and n_words > 2:
                rows = [list(range(0, 2)), list(range(2, n_words))]
            elif side:
                rows = [[i] for i in range(n_words)]
            else:
                est_total = sum(widths_est) + gap * max(0, n_words - 1)
                if not seam and est_total > width * 0.80 and n_words >= 3:
                    split_at = 2 if n_words == 4 else (n_words + 1) // 2
                    rows = [list(range(0, split_at)), list(range(split_at, n_words))]
                else:
                    rows = [list(range(n_words))]

            row_limit = width * (0.38 if side else 0.80)
            if side and dyn_limit is not None:
                row_limit = min(row_limit, dyn_limit)

            row_data = []
            row_heights = []
            for row in rows:
                row_widths = [widths_est[i] for i in row]
                row_total = sum(row_widths) + gap * max(0, len(row) - 1)
                fit = min(1.0, row_limit / max(1.0, row_total))
                scaled = [w * fit for w in row_widths]
                act_gap = gap * fit
                total_w = sum(scaled) + act_gap * max(0, len(row) - 1)
                row_h = max((sizes[i] * fit for i in row), default=base_fs)
                row_data.append({"row": row, "fit": fit, "widths": scaled, "gap": act_gap, "total": total_w, "height": row_h})
                row_heights.append(row_h)

            block_h = sum(row_heights) + line_gap * max(0, len(rows) - 1)
            max_row_w = max((rd["total"] for rd in row_data), default=0.0)
            half_w = max_row_w / 2.0

            if seam:
                center_x = width / 2.0
                center_y = height * 0.50
            else:
                if dyn_cx is not None:
                    center_x = dyn_cx
                elif side == "left":
                    center_x = min(width * 0.28, width * 0.5 - head_margin - half_w)
                elif side == "right":
                    center_x = max(width * 0.72, width * 0.5 + head_margin + half_w)
                else:
                    center_x = width / 2.0
                center_x = max(half_w + 24.0, min(width - half_w - 24.0, center_x))

                if cue_conflict:
                    fallback_y = dyn_cy if dyn_cy is not None else height * base_y_ratio
                    center_y = _caption_band_center(fallback_y, block_h, height)
                else:
                    if dyn_cy is not None:
                        center_y = dyn_cy
                    elif side:
                        center_y = height * (0.32 if vertical_slot == "head" else 0.52)
                    else:
                        center_y = height * base_y_ratio
                    top_limit = height * 0.22 + block_h / 2.0
                    bottom_limit = height * 0.82 - block_h / 2.0
                    if top_limit <= bottom_limit:
                        center_y = max(top_limit, min(bottom_limit, center_y))

            words = []
            cursor_y = center_y - block_h / 2.0
            phrase_end_ms = round(phrase["end"] * 1000)
            for row_idx, rd in enumerate(row_data):
                row = rd["row"]
                widths = rd["widths"]
                fit = rd["fit"]
                act_gap = rd["gap"]
                cy = cursor_y + rd["height"] / 2.0
                cursor_y += rd["height"] + line_gap
                left = center_x - rd["total"] / 2.0
                cursor_x = left
                for col_idx, i in enumerate(row):
                    word_w = widths[col_idx]
                    word = source[i]
                    is_emphasis = i == emphasis_idx
                    w_font = "Instrument Serif" if (is_split and is_emphasis) else font_name
                    words.append({
                        "text": text_list[i],
                        "startMs": round(word["start"] * 1000),
                        "endMs": phrase_end_ms,
                        "x": round(cursor_x + word_w / 2.0, 3),
                        "y": round(cy, 3),
                        "width": round(word_w, 3),
                        "fontSize": round(sizes[i] * fit, 2),
                        "color": highlight_color if is_emphasis else font_color,
                        "font": w_font,
                        "styleVariant": "script" if (is_split and is_emphasis) else ("pop" if not is_split else "regular"),
                        "lineIndex": row_idx,
                        "rotation": 0,
                        "decoration": "none",
                        "emphasis": is_emphasis,
                    })
                    cursor_x += word_w + act_gap

            plan["phrases"].append({
                "startMs": round(phrase["start"] * 1000),
                "endMs": phrase_end_ms,
                "variant": "seam" if seam else effect,
                "captionSide": side,
                "verticalSlot": vertical_slot,
                "lineIndex": 0,
                "words": words,
            })
    finally:
        if cap is not None:
            try:
                cap.release()
            except Exception:
                pass
    return _enforce_no_caption_collision(plan)


def build_split_contrast_plan(transcript, clip_start, clip_end, **kwargs):
    return _build_sync_word_plan(transcript, clip_start, clip_end, effect="split_contrast", **kwargs)


def build_kinetic_pop_plan(transcript, clip_start, clip_end, **kwargs):
    return _build_sync_word_plan(transcript, clip_start, clip_end, effect="kinetic_pop", **kwargs)


def render_split_contrast(plan, video_path, output_path, timeout=1800, hook_config=None, motion_cues=None):
    return render_multi_style(
        video_path, plan, output_path, timeout=timeout, hook_config=hook_config, motion_cues=motion_cues
    )


def render_kinetic_pop(plan, video_path, output_path, timeout=1800, hook_config=None, motion_cues=None):
    return render_multi_style(
        video_path, plan, output_path, timeout=timeout, hook_config=hook_config, motion_cues=motion_cues
    )


def solve_spatial_overlay(face_box=None, head_box=None, behind_head=None, width=1080, height=1920,
                          subtitle_top=None, face_center_x=None):
    """Face-aware spatial overlay anchor with zero-overlap against behind-head and subtitles."""
    width = float(width or 1080)
    height = float(height or 1920)
    if subtitle_top is None:
        subtitle_top = height * 0.74
    if face_box:
        try:
            fx, fy, fw, fh = [float(v) for v in face_box[:4]]
        except (TypeError, ValueError):
            fx = fy = fw = fh = 0.0
        if face_center_x is None:
            face_center_x = (fx + fw / 2.0) / width
        face_left = fx
        face_right = fx + fw
    else:
        face_left = face_right = None
        if face_center_x is None:
            face_center_x = 0.5
    side = "right" if float(face_center_x) <= 0.5 else "left"
    margin_edge = 32.0
    margin_face = 24.0
    pocket_w = width * 0.34
    if face_box:
        if side == "right":
            available = width - margin_edge - (face_right + margin_face)
        else:
            available = (face_left - margin_face) - margin_edge
        pocket_w = min(pocket_w, available)
    if pocket_w < width * 0.18:
        pocket_w = width * 0.18
    x = margin_edge if side == "left" else width - margin_edge - pocket_w
    if behind_head:
        try:
            bh_bottom = float(behind_head.get("bottom") or behind_head.get("y", 0) + behind_head.get("height", 0))
        except (TypeError, ValueError, AttributeError):
            bh_bottom = 0.0
        top = max(bh_bottom + 40.0, height * 0.50)
    else:
        top = height * 0.26
    available_h = (subtitle_top - 48.0) - top
    if available_h <= 0:
        return None
    h = min(height * 0.30, available_h)
    bottom = top + h
    if bottom > subtitle_top - 48.0:
        h = max(0.0, subtitle_top - 48.0 - top)
        bottom = top + h
    if h < height * 0.08:
        return None
    anchor_zone = ("right" if side == "right" else "left") + (
        "_chest" if behind_head else ("_shoulder" if top < height * 0.48 else "_chest")
    )
    return {
        "side": side,
        "x": round(x, 2),
        "y": round(top, 2),
        "width": round(pocket_w, 2),
        "height": round(h, 2),
        "top": round(top, 2),
        "bottom": round(bottom, 2),
        "zone": anchor_zone,
    }


def compute_speaker_safe_pockets(video_path, windows, width=1080, height=1920):
    """Return per-window face/head boxes, visible speaker flag, and spatial overlay anchor.

    Fail-open: when video/frames cannot be inspected, default to a centered visible
    speaker so rendering is never blocked.
    """
    results = {}
    cap = None
    try:
        import cv2
        if video_path and os.path.isfile(video_path):
            cap = cv2.VideoCapture(video_path)
    except Exception:
        cap = None
    try:
        for item in windows or []:
            if isinstance(item, dict):
                cue_id = str(item.get("id") or item.get("cue_id") or f"window_{len(results)}")
                start = float(item.get("start") or item.get("start_offset") or 0.0)
                end = float(item.get("end") or (start + float(item.get("duration") or 3.0)))
            else:
                cue_id = str(item[0])
                start = float(item[1])
                end = float(item[2])
            mid = max(0.0, (start + end) / 2.0)
            face_box = None
            body_box = None
            frame_w, frame_h = width, height
            if cap is not None:
                try:
                    import cv2
                    cap.set(cv2.CAP_PROP_POS_MSEC, mid * 1000.0)
                    ok, frame = cap.read()
                    if ok and frame is not None:
                        frame_h, frame_w = frame.shape[:2]
                        try:
                            import main as _m
                            faces = _m.detect_face_candidates(frame)
                            if faces:
                                best = max(faces, key=lambda f: f.get("score", 0))
                                bx, by, bw, bh = best["box"]
                                sx, sy = width / float(frame_w), height / float(frame_h)
                                face_box = [bx * sx, by * sy, bw * sx, bh * sy]
                        except Exception:
                            face_box = None
                        try:
                            import main as _m
                            bb = _m.detect_full_person_yolo(frame)
                            if bb:
                                sx, sy = width / float(frame_w), height / float(frame_h)
                                body_box = [bb[0] * sx, bb[1] * sy, bb[2] * sx, bb[3] * sy]
                        except Exception:
                            body_box = None
                except Exception:
                    pass
            speaker_visible = bool(face_box or body_box) or cap is None
            if face_box:
                fx, fy, fw, fh = face_box
                head_box = {
                    "top": round(max(0.0, fy - fh * 0.35), 2),
                    "bottom": round(fy + fh * 1.15, 2),
                    "center_x": round(fx + fw / 2.0, 2),
                    "y": round(max(0.0, fy - fh * 0.35), 2),
                    "height": round(fh * 1.5, 2),
                }
                face_center_x = (fx + fw / 2.0) / width
            else:
                head_box = {
                    "top": round(height * 0.22, 2),
                    "bottom": round(height * 0.44, 2),
                    "center_x": round(width * 0.5, 2),
                    "y": round(height * 0.22, 2),
                    "height": round(height * 0.22, 2),
                }
                face_center_x = 0.5
            spatial = solve_spatial_overlay(
                face_box=face_box, head_box=head_box, behind_head=None,
                width=width, height=height, face_center_x=face_center_x,
            )
            results[cue_id] = {
                "face_box": face_box,
                "head_box": head_box,
                "body_box": body_box,
                "face_center_x": round(face_center_x, 4),
                "free_side": "right" if face_center_x <= 0.5 else "left",
                "speaker_visible": speaker_visible,
                "spatial": spatial,
            }
    finally:
        try:
            if cap is not None:
                cap.release()
        except Exception:
            pass
    return results
