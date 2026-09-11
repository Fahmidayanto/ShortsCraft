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


def build_dynamic_plan(transcript, clip_start, clip_end, *, width=1080, height=1920,
                       alignment="bottom", fontsize=44, font_name="Arial",
                       font_color="#FFFFFF", highlight_color="#F8FF62",
                       border_color="#161320", border_width=2, uppercase=False,
                       bg_color="#000000", bg_opacity=0, split_ranges=None,
                       side_punch_ranges=None):
    """Reuse phrase boundaries/keyword ranking; change treatment per phrase.

    Position stays inside the selected band, with compact captions at split
    seams. No identity recognition, random choices, or remote model calls.
    Coordinates and sizes are supplied to both renderers, avoiding text reflow.
    """
    width, height = max(1, int(width)), max(1, int(height))
    unit = min(width / 1080, height / 1920)
    body = _clamp_number(fontsize, 20, 64, 44) * 1.35 * unit
    palette = [highlight_color, "#FF89E5", "#7DE8FF"]
    plan = {"width": width, "height": height, "fontFamily": _sanitize_font_name(font_name),
            "borderColor": border_color, "borderWidth": _clamp_number(border_width, 0, 10, 2) * 1.5 * unit,
            "background": bg_color, "backgroundOpacity": _clamp_number(bg_opacity, 0, 1, 0),
            "phrases": []}
    previous = None
    for index, phrase in enumerate(build_story_plan(transcript, clip_start, clip_end, split_ranges)):
        source, key = phrase["words"], phrase["keyword"]
        variant = ("stack", "scribble", "tilt", "underline", "badge")[index % 5]
        numeric = next((i for i, w in enumerate(source) if any(c.isdigit() for c in w["text"])), None)
        if numeric is not None:
            key = numeric
            if previous != "badge":
                variant = "badge"
        if variant == previous:
            variant = "underline" if variant != "underline" else "stack"
        previous = variant
        seam = phrase["layout"] == "seam"
        if seam:
            variant = "seam"
        side = not seam and any(a < phrase["end"] and b > phrase["start"]
                                for a, b in (side_punch_ranges or []))
        if side:
            variant = "side"
        color = palette[index % len(palette)]
        text = [w["text"].upper() if uppercase else w["text"] for w in source]
        hero_scale = 1.45 if side else 1.6
        sizes = [body * (hero_scale if i == key and not seam else 1) for i in range(len(source))]
        rows = ([list(range(key)), [key], list(range(key + 1, len(source)))]
                if variant in ("stack", "tilt", "side") else [list(range(len(source)))])
        estimated_width = sum(_glyph_width(t, font_name, size) for t, size in zip(text, sizes)) + 18 * unit * (len(source) - 1)
        if not seam and estimated_width > width * .88:
            rows = [list(range(key)), [key], list(range(key + 1, len(source)))]
        rows = [row for row in rows if row]
        center_y = height * (.37 if side else
                             .5 if seam else
                             {"top": .22, "middle": .48, "bottom": .73}.get(alignment, .73))
        center_x = width * (.74 if side else .48)
        row_limit = width * (.43 if side else .76)
        words = []
        for row_index, row in enumerate(rows):
            widths = [_glyph_width(text[i], font_name, sizes[i]) for i in row]
            gap = 18 * unit
            fit = min(1, row_limit / (sum(widths) + gap * max(0, len(row) - 1)))
            widths = [w * fit for w in widths]
            total = sum(widths) + gap * fit * max(0, len(row) - 1)
            shift = (row_index - (len(rows) - 1) / 2) * 22 * unit if variant == "tilt" else 0
            left = center_x - total / 2 + shift
            cy = center_y + (row_index - (len(rows) - 1) / 2) * body * 1.55
            for i, word_width in zip(row, widths):
                word = source[i]
                words.append({"text": text[i], "startMs": round(word["start"] * 1000),
                              "endMs": round(phrase["end"] * 1000),
                              "x": round(left + word_width / 2, 3), "y": round(cy, 3),
                              "width": round(word_width, 3), "fontSize": round(sizes[i] * fit, 3),
                              "color": color if i == key else font_color,
                              "rotation": -3 if i == key and variant == "tilt" else 0,
                              "decoration": variant if i == key and variant in ("badge", "underline", "scribble") else "none",
                              "emphasis": i == key})
                left += word_width + gap * fit
        plan["phrases"].append({"startMs": round(phrase["start"] * 1000),
                                "endMs": round(phrase["end"] * 1000), "variant": variant, "words": words})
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

    def event(word, tags, text, layer=1):
        start, end = word["startMs"] / 1000, word["endMs"] / 1000
        if end - start >= .01:
            events.append(f"Dialogue: {layer},{_ass_time(start)},{_ass_time(end)},Default,,0,0,0,,{{{tags}}}{text}")

    for phrase in plan["phrases"]:
        for word in phrase["words"]:
            x, y, fs = word["x"], word["y"], word["fontSize"]
            duration = word["endMs"] - word["startMs"]
            entrance, fade = max(1, min(160, duration // 2)), max(0, min(70, duration // 4))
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
                    f"\\fs{fs:.3f}\\frz{-word['rotation']}\\1c{_hex_to_ass_inline_color(fill)}"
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
