"""Which stretches of a rendered clip use which layout, kept next to the clip.

reframe_v2 decides a layout per scene (TRACK, GENERAL, SPLIT, ...) and renders
it, and nothing downstream used to know. Captions need to: on a SPLIT scene
the two speakers sit one above the other and the seam between the halves is
the emptiest place in the frame, so that is where the captions go (OpusClip
does the same). On every other layout they stay at the bottom.

The ranges travel as a sidecar ``<clip>.layout.json`` written by the render,
because the render happens in four different places (the job pipeline, the
recut/rerender, the manual reframe and the v1 fallback, which writes none)
and a return value would have to be threaded through all of them. Times are
in the CLIP's own timeline, which is also the timeline captions are laid on.
Whoever updates a clip's metadata copies them into ``layout_ranges`` so
/api/subtitle can find them after the sidecar is gone.
"""
import json
import os

SIDECAR_SUFFIX = ".layout.json"


def sidecar_path(video_path):
    return video_path + SIDECAR_SUFFIX


def resolve_sidecar_path(video_path):
    """Find sidecar path, falling back to original clip name if this is a derived file."""
    direct = sidecar_path(video_path)
    if os.path.exists(direct):
        return direct

    import re
    dirname, filename = os.path.split(video_path)
    cleaned = filename
    prev = None
    while prev != cleaned:
        prev = cleaned
        cleaned = re.sub(r'^(?:hooked_\d+_|subtitled_\d+_|subtitled_|edited_)', '', cleaned)

    if cleaned != filename:
        candidate = os.path.join(dirname, sidecar_path(cleaned))
        if os.path.exists(candidate):
            return candidate

    m = re.search(r'(_clip_\d+\.mp4)', filename)
    if m:
        clip_marker = m.group(1)
        try:
            for fname in os.listdir(dirname):
                if fname.endswith(clip_marker + SIDECAR_SUFFIX):
                    candidate = os.path.join(dirname, fname)
                    if os.path.exists(candidate):
                        return candidate
        except OSError:
            pass

    return direct


def write(video_path, ranges):
    """``ranges``: iterable of (start_s, end_s, strategy). Best effort: a
    failure here must never fail a render that already succeeded."""
    payload = [{"start": round(float(s), 3), "end": round(float(e), 3),
                "layout": str(layout).lower()} for s, e, layout in ranges]
    try:
        with open(sidecar_path(video_path), "w") as f:
            json.dump({"ranges": payload}, f)
    except OSError:
        pass
    return payload


def read(video_path):
    """The ranges recorded for this file, or [] (no sidecar, v1 render, or
    a file that was never reframed)."""
    target = resolve_sidecar_path(video_path)
    try:
        with open(target) as f:
            data = json.load(f)
    except (OSError, ValueError):
        return []
    return normalise(data.get("ranges"))


def normalise(ranges):
    """Accept the sidecar/metadata shape or bare tuples; drop anything odd
    (an old metadata file, a hand-edited value) instead of raising."""
    out = []
    for r in ranges or []:
        try:
            if isinstance(r, dict):
                s, e, layout = r["start"], r["end"], r.get("layout", "")
            elif len(r) == 2:
                s, e, layout = r[0], r[1], ""
            else:
                s, e, layout = r[0], r[1], r[2]
            s, e = float(s), float(e)
        except (KeyError, TypeError, ValueError, IndexError):
            continue
        if e > s:
            out.append({"start": s, "end": e, "layout": str(layout).lower()})
    return out


def split_ranges(ranges):
    """(start, end) pairs of the stretches where captions belong on the seam."""
    return [(r["start"], r["end"]) for r in normalise(ranges) if r["layout"] == "split"]


def side_punch_ranges(ranges):
    """Legacy (start, end) pairs for every side-caption punch."""
    return [(r["start"], r["end"]) for r in normalise(ranges)
            if r["layout"] in ("side_punch", "side_punch_left", "side_punch_right")]


def side_punch_zones(ranges):
    """(start, end, caption_side) triples; legacy punches open the right."""
    zones = []
    for r in normalise(ranges):
        if r["layout"] == "side_punch_left":
            zones.append((r["start"], r["end"], "left"))
        elif r["layout"] in ("side_punch", "side_punch_right"):
            zones.append((r["start"], r["end"], "right"))
    return zones


def in_split(t, splits):
    return any(s <= t < e for s, e in splits or [])


def remap(ranges, segments):
    """Carry ranges across a cut-and-concat. ``segments`` are the kept
    stretches of the SOURCE file in order ({"start", "end"}); the output is
    those segments back to back, so each range is clipped to every segment it
    overlaps and shifted to where that segment landed. This is what the fast
    rerender needs: it never reframes, so the only layout information it can
    have is the canonical clip's, seen through the new cut."""
    out = []
    offset = 0.0
    for seg in segments or []:
        try:
            seg_s, seg_e = float(seg["start"]), float(seg["end"])
        except (KeyError, TypeError, ValueError):
            continue
        if seg_e <= seg_s:
            continue
        for r in normalise(ranges):
            s, e = max(r["start"], seg_s), min(r["end"], seg_e)
            if e > s:
                out.append({"start": round(s - seg_s + offset, 3),
                            "end": round(e - seg_s + offset, 3),
                            "layout": r["layout"]})
        offset += seg_e - seg_s
    return out
