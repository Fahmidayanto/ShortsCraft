"""One deterministic caption layout for the editor preview and ASS export."""
from functools import lru_cache
import json
import os
from pathlib import Path
import subprocess

from PIL import ImageFont

from phrase_story import build_story_plan
from subtitles import (_ass_time, _escape_ass_text, _hex_to_ass_inline_color,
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


def video_canvas(video_path):
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
         "stream=width,height", "-of", "json", video_path],
        capture_output=True, text=True, check=True, timeout=30)
    stream = json.loads(result.stdout)["streams"][0]
    return int(stream["width"]), int(stream["height"])


def render_multi_style(video_path, plan, output_path, timeout=1800):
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
        "clipIndex": 0,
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
            "hook": None,
            "effects": None,
        },
    }
    request = Request(f"{service}/render", data=json.dumps(payload).encode(),
                      headers={"Content-Type": "application/json"}, method="POST")
    with urlopen(request, timeout=30) as response:
        render_id = json.load(response)["renderId"]

    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        with urlopen(f"{service}/render/{quote(render_id)}", timeout=30) as response:
            status = json.load(response)
        if status["status"] == "done":
            rendered = os.path.join(os.path.dirname(output_path),
                                    os.path.basename(status["outputUrl"]))
            os.replace(rendered, output_path)
            return True
        if status["status"] == "error":
            raise RuntimeError(status.get("error") or "Remotion render failed")
        time.sleep(.5)
    raise TimeoutError("Remotion render timed out")


def _evaluate_body_collision(cap, mid_sec, width, height, proposed_side, alignment="bottom", is_multi_style=False):
    """Dynamically detects face and body boundaries to find collision-free caption placement."""
    if cap is None:
        return (proposed_side, None, None)

    try:
        import cv2
        cap.set(cv2.CAP_PROP_POS_MSEC, max(0, mid_sec * 1000))
        ret, frame = cap.read()
        if not ret or frame is None:
            return (proposed_side, None, None)

        try:
            import main as _m
            faces = _m.detect_face_candidates(frame)
        except Exception:
            faces = []

        if not faces:
            return (proposed_side, None, None)

        best_face = max(faces, key=lambda f: f.get('score', 0))
        fx, fy, fw, fh = best_face['box']
        h, w, _ = frame.shape

        # Measure horizontal shoulder/chest span centered on face
        face_center_x = (fx + fw / 2.0) / float(w)
        shoulder_span = (fw * 1.35) / float(w)
        body_left = max(0.0, face_center_x - shoulder_span)
        body_right = min(1.0, face_center_x + shoulder_span)

        # Torso and mic span downward from chin
        torso_bottom = min(0.85, (fy + fh + 2.0 * fh) / float(h))

        collision = False
        if proposed_side == "right" and body_right > 0.52:
            collision = True
        elif proposed_side == "left" and body_left < 0.48:
            collision = True

        if collision:
            # Shift away from body to safe lower-third
            safe_y = max(torso_bottom + 0.04, 0.79 if is_multi_style else 0.73)
            safe_y = min(safe_y, 0.86)
            return (None, width * 0.50, height * safe_y)
        elif proposed_side in ("left", "right"):
            target_x = width * (0.78 if proposed_side == "right" else 0.22)
            return (proposed_side, target_x, height * 0.55)

    except Exception:
        pass

    return (proposed_side, None, None)


def build_dynamic_plan(transcript, clip_start, clip_end, *, width=1080, height=1920,
                       alignment="bottom", fontsize=44, font_name="Arial",
                       font_color="#FFFFFF", highlight_color="#F8FF62",
                       border_color="#161320", border_width=2, uppercase=False,
                       bg_color="#000000", bg_opacity=0, split_ranges=None,
                       side_punch_ranges=None, style_mode="dynamic", video_path=None):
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
        seam = phrase["layout"] == "seam"
        caption_side = None
        if not seam:
            for zone in side_punch_ranges or []:
                a, b, *direction = zone
                if a < phrase["end"] and b > phrase["start"]:
                    caption_side = (direction[0] if direction and
                                    direction[0] in ("left", "right") else "right")
                    break
        if is_multi_style and not seam and caption_side is None and side_punch_ranges:
            caption_side = "left" if index % 2 == 0 else "right"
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
        mid_sec = (phrase["start"] + phrase["end"]) / 2.0
        dyn_side, dyn_cx, dyn_cy = _evaluate_body_collision(
            cap, mid_sec, width, height, caption_side, alignment, is_multi_style)

        if dyn_cx is not None and dyn_cy is not None:
            caption_side = dyn_side
            side = caption_side is not None
            center_x = dyn_cx
            center_y = dyn_cy
        else:
            # Side captions belong beside the torso. Lower-third captions stay clear of
            # face, chest, and microphone (~0.79 height), well above social UI bars.
            bottom_pos = .79 if is_multi_style else .73
            center_y = height * (.55 if side else
                                 .5 if seam else
                                 {"top": .22, "middle": .48, "bottom": bottom_pos}.get(alignment, bottom_pos))
            center_x = width * ({"left": .22, "right": .78}.get(caption_side, .50))
        words = []
        for row_index, row in enumerate(rows):
            widths = [_glyph_width(text[i], phrase_font, sizes[i]) for i in row]
            fit = min(1.0, row_limit / max(1, sum(widths) + gap * max(0, len(row) - 1)))
            widths = [w * fit for w in widths]
            actual_gap = gap * fit
            total = sum(widths) + actual_gap * max(0, len(row) - 1)
            shift = (row_index - (len(rows) - 1) / 2) * 22 * unit if variant in ("tilt", "glitch") else 0
            left = center_x - total / 2 + shift
            cy = center_y + (row_index - (len(rows) - 1) / 2) * body * 1.55
            max_size = max(sizes[i] * fit for i in row) if row else body
            if cy + max_size > height * 0.89:
                cy = height * 0.89 - max_size
            if cy - max_size < height * 0.05:
                cy = height * 0.05 + max_size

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
                    "x": round(left + word_width / 2, 3),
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
    return plan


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

    for phrase in plan["phrases"]:
        phrase_variant = phrase.get("variant", "stack")
        for word in phrase["words"]:
            x, y, fs = word["x"], word["y"], word["fontSize"]
            duration = word["endMs"] - word["startMs"]
            entrance, fade = max(1, min(160, duration // 2)), max(0, min(70, duration // 4))

            if is_multi_style:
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
