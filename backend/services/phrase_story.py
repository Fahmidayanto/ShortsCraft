"""Transcript-driven captions, emphasis zooms and vector reaction stickers.

Runs after the existing face reframe, in the same FFmpeg pass as captions.
All cues share clip-relative word timestamps. No network, model, or emoji font.
"""
import json
import math
import re
import subprocess
from fractions import Fraction

from pipeline.ffmpeg_utils import escape_filter_value, video_encode_args, QUALITY, METADATA_SCRUB
from engine.subtitles import merge_continuation_words, _ass_time, _escape_ass_text


STOP_WORDS = set("a an the this that it is are was be to of for and or in on with my your i you we they it's yang dan di ke dari ini itu saya kamu kita untuk dengan adalah bisa akan sudah lebih".split())
REACTIONS = {
    "surprise": set("crazy unbelievable amazing wow shocking insane gila wow mengejutkan luar biasa".split()),
    "spark": set("best important secret tips tip better berhasil terbaik penting rahasia mudah cepat".split()),
    "growth": set("grow growth increase meningkat naik berkembang".split()),
}


def _token(text):
    return re.sub(r"[^\w]", "", text.casefold())


def build_story_plan(transcript, clip_start, clip_end, split_ranges=None):
    """Bound phrases by punctuation, silence, 4 words, 32 chars or 1.8s.

    Keyword selection is a small Indonesian/English heuristic, not semantic AI.
    Split scenes use seam captions with no zoom/stickers for the entire phrase.
    """
    if not all(math.isfinite(t) for t in (clip_start, clip_end)) or clip_end <= clip_start:
        return []
    raw = [w for s in transcript.get("segments", []) for w in s.get("words", [])]
    words = []
    for w in merge_continuation_words(raw):
        try:
            start, end = float(w["start"]), float(w["end"])
        except (KeyError, ValueError, TypeError):
            continue
        text = " ".join(str(w.get("word", "")).split())
        if not text or not math.isfinite(start) or not math.isfinite(end):
            continue
        start, end = max(0, start - clip_start), min(clip_end - clip_start, end - clip_start)
        if end > start:
            words.append({"text": text, "start": start, "end": end})
    words.sort(key=lambda w: w["start"])
    groups, current = [], []
    for word in words:
        if current and (len(current) >= 4
                        or sum(len(w["text"]) + 1 for w in current) + len(word["text"]) > 32
                        or word["end"] - current[0]["start"] > 1.8
                        or word["start"] - current[-1]["end"] > .38
                        or re.search(r"[.!?;,:]$", current[-1]["text"])):
            groups.append(current)
            current = []
        current.append(word)
    if current:
        groups.append(current)

    norm_splits = []
    for r in split_ranges or []:
        try:
            if isinstance(r, dict):
                s, e = r.get("start", 0), r.get("end", 0)
            elif len(r) >= 2:
                s, e = r[0], r[1]
            else:
                continue
            s, e = float(s), float(e)
            if e > s:
                norm_splits.append((s, e))
        except (ValueError, TypeError, IndexError):
            continue

    plan, last_zoom, last_sticker = [], -10.0, -10.0
    for index, group in enumerate(groups):
        start, end = group[0]["start"], max(w["end"] for w in group)
        if index + 1 < len(groups):
            end = min(end, groups[index + 1][0]["start"])
        if end <= start:
            continue
        split = any(a < end and b > start for a, b in norm_splits)
        ranked = [(i, kind) for i, w in enumerate(group)
                  for kind, tokens in REACTIONS.items() if _token(w["text"]) in tokens]
        keyword = ranked[0][0] if ranked else max(
            range(len(group)), key=lambda i: ( _token(group[i]["text"]) not in STOP_WORDS,
                                              len(group[i]["text"])))
        cue = group[keyword]["start"]
        reaction = ranked[0][1] if ranked and not split and cue - last_sticker >= 5 else None
        if reaction:
            last_sticker = cue
        zoom = not split and cue - last_zoom >= 2.8 and end - cue >= .25
        if zoom:
            last_zoom = cue
        plan.append({"start": start, "end": end, "words": group, "keyword": keyword,
                     "cue": cue, "layout": "seam" if split else ("stack", "stagger", "center")[index % 3],
                     "color": "#F8FF62" if index % 2 == 0 else "#FF89E5",
                     "reaction": reaction, "zoom": zoom,
                     "panel": reaction == "surprise" and end - cue >= .55})
    return plan


def _ass_color(color):
    return "&H" + color[5:7] + color[3:5] + color[1:3] + "&"


def write_story_ass(plan, path, width, height):
    """Explicit canvas and individually positioned words avoid subtitle reflow."""
    if not plan:
        return False
    # Same proportions on portrait, square and landscape canvases.
    unit = min(width / 1080, height / 1920)
    body, hero = 48 * unit, 80 * unit
    header = (
        f"[Script Info]\nScriptType: v4.00+\nPlayResX: {width}\nPlayResY: {height}\n"
        "WrapStyle: 2\nScaledBorderAndShadow: yes\n\n[V4+ Styles]\n"
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n"
        f"Style: Default,Arial,{body:.2f},&H00FFFFFF,&H00FFFFFF,&H00202020,&H80000000,-1,0,0,0,100,100,0,0,1,{2*unit:.2f},0,5,0,0,0,1\n\n"
        "[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
    )
    events = []

    def event(start, end, tags, text, layer=2):
        if end - start >= .01:
            events.append(f"Dialogue: {layer},{_ass_time(start)},{_ass_time(end)},Default,,0,0,0,,{{{tags}}}{text}")

    def drawing(start, end, x, y, shape, color, scale=1, layer=1):
        event(start, end, f"\\an7\\pos({x:.2f},{y:.2f})\\p1\\bord0\\shad0\\1c{_ass_color(color)}"
              f"\\fscx{scale*100:.2f}\\fscy{scale*100:.2f}\\fad(80,100)", shape, layer)

    for phrase in plan:
        words, key, layout = phrase["words"], phrase["keyword"], phrase["layout"]
        x = width * (.46 if layout == "stagger" else .48)
        y = height * (.5 if layout == "seam" else .68)
        # One compact line at the two-speaker seam; other layouts emphasize a
        # large keyword on its own row, with supporting text above and below.
        sizes = [hero if i == key else body for i in range(len(words))]
        if layout == "seam":
            sizes = [body * (1.25 if i == key else 1) for i in range(len(words))]
        rows = [list(range(len(words)))] if layout in ("center", "seam") else [
            list(range(key)), [key], list(range(key + 1, len(words)))]
        rows = [row for row in rows if row]
        hero_box = None
        for row_index, row in enumerate(rows):
            # Conservative width estimate including bold glyphs and pop scale.
            widths = [max(1, len(words[i]["text"])) * sizes[i] * .68 for i in row]
            gap = 14 * unit
            fit = min(1, width * .76 / (sum(widths) + gap * (len(row) - 1)))
            widths = [w * fit for w in widths]
            total = sum(widths) + gap * fit * (len(row) - 1)
            cx = x + ((row_index - 1) * 30 * unit if layout == "stagger" else 0)
            left = cx - total / 2
            cy = y + (row_index - (len(rows) - 1) / 2) * 91 * unit
            for i, text_width in zip(row, widths):
                word = words[i]
                wx = left + text_width / 2
                font_size = sizes[i] * fit
                color = phrase["color"] if i == key else "#FFFFFF"
                tags = (f"\\an5\\pos({wx:.2f},{cy:.2f})\\fs{font_size:.2f}"
                        f"\\1c{_ass_color(color)}\\fscx94\\fscy94"
                        "\\t(0,120,\\fscx100\\fscy100)")
                event(word["start"], phrase["end"], tags, _escape_ass_text(word["text"]))
                if i == key:
                    hero_box = (wx - text_width / 2, cy + font_size * .62, text_width)
                left += text_width + gap * fit
        if hero_box and layout != "seam":
            hx, hy, hw = hero_box
            # A drawn underline accents the keyword, timed to its arrival.
            drawing(phrase["cue"] + .12, phrase["end"], hx, hy,
                    f"m 0 2 l {hw*.55:.2f} 0 {hw:.2f} 3 {hw:.2f} 5 0 5", "#FFFFFF")
        reaction = phrase["reaction"]
        if reaction:
            cue, end = phrase["cue"], phrase["end"]
            sx, sy = width * .77, height * .56
            s = unit * .9
            if reaction == "surprise":
                # Vector surprised face: identical on servers without emoji fonts.
                circle = "m 60 0 b 93 0 120 27 120 60 120 93 93 120 60 120 27 120 0 93 0 60 0 27 27 0 60 0"
                for px, py, sc in [(sx, sy, s), (width*.06, height*.61, s*.7)]:
                    drawing(cue, end, px, py, circle, "#FFD34E", sc)
                    for ex in (32, 77):
                        drawing(cue, end, px+ex*sc, py+34*sc, "m 0 0 l 11 0 11 18 0 18", "#30213A", sc, 2)
                    drawing(cue, end, px+45*sc, py+70*sc, "m 15 0 b 35 0 35 32 15 32 -5 32 -5 0 15 0", "#30213A", sc, 2)
            elif reaction == "growth":
                drawing(cue, end, sx, sy, "m 0 90 l 0 64 25 64 25 90 m 36 90 l 36 35 61 35 61 90 m 72 90 l 72 0 97 0 97 90", "#F8FF62", s)
            else:
                drawing(cue, end, sx, sy, "m 50 0 l 62 36 100 50 62 63 50 100 37 63 0 50 37 36", "#FF89E5", s)
    with open(path, "w", encoding="utf-8-sig") as handle:
        handle.write(header + "\n".join(events) + "\n")
    return True


def story_video_filter(plan, width, height, fps):
    """Small emphasis push, then optional inset panel; captions are burned last."""
    zooms, panels = [], []
    for phrase in plan:
        cue, end = phrase["cue"], phrase["end"]
        if phrase["zoom"] and not phrase["panel"]:
            # Fast rise, short hold, smooth release, maximum 8% additional crop.
            release = min(.22, (end - cue) / 3)
            zooms.append(f"if(between(it,{cue:.4f},{end:.4f}),0.08*min(min((it-{cue:.4f})/0.12,1),({end:.4f}-it)/{release:.4f}),0)")
        if phrase["panel"]:
            panels.append(f"if(between(t,{cue:.4f},{end:.4f}),0.18*min(min((t-{cue:.4f})/0.16,1),({end:.4f}-t)/0.16),0)")
    filters = []
    if zooms:
        filters.append(f"zoompan=z='1+{'+'.join(zooms)}':x='iw/2-iw/zoom/2':y='(ih-ih/zoom)*0.38':d=1:s={width}x{height}:fps={fps}")
    if panels:
        scale = f"1-({'+'.join(panels)})"
        filters.extend([
            f"scale=w='trunc({width}*({scale})/2)*2':h='trunc({height}*({scale})/2)*2':eval=frame",
            f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=0x160D29:eval=frame",
            "setsar=1",
        ])
    return ",".join(filters)


def render_phrase_story(video_path, transcript, clip_start, clip_end, ass_path, output_path, split_ranges=None):
    plan = build_story_plan(transcript, clip_start, clip_end, split_ranges)
    if not plan:
        return False
    probe = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0",
                            "-show_entries", "stream=width,height,avg_frame_rate", "-of", "json", video_path],
                           capture_output=True, text=True, check=True, timeout=30)
    stream = json.loads(probe.stdout)["streams"][0]
    width, height = int(stream["width"]), int(stream["height"])
    fps = Fraction(stream["avg_frame_rate"])
    if not (width > 0 and height > 0 and 0 < fps <= 240):
        raise ValueError("Invalid video dimensions or frame rate")
    write_story_ass(plan, ass_path, width, height)
    import os
    fonts = escape_filter_value(os.path.join(os.path.dirname(__file__), "fonts"))
    captions = f"ass=filename='{escape_filter_value(ass_path)}':fontsdir='{fonts}'"
    motion = story_video_filter(plan, width, height, str(fps))
    vf = f"{motion},{captions}" if motion else captions
    result = subprocess.run(["ffmpeg", "-y", "-i", video_path, "-vf", vf,
                             "-c:a", "copy", *video_encode_args(QUALITY), *METADATA_SCRUB,
                             "-movflags", "+faststart", output_path],
                            stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=1800)
    if result.returncode:
        raise RuntimeError(result.stderr.decode(errors="replace")[-2500:])
    return True
