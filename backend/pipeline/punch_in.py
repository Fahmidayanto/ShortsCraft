"""Punch-in: a short push toward the subject on the beats that carry the clip.

Not a layout. Every other mode here decides WHERE the frame sits; this one
decides when it moves in, which is the difference between a clip that reads as
footage and one that reads as edited. A static crop for 45 seconds is the single
most "unedited" thing a vertical clip can do.

The push is deliberately small. Anything past ~15% starts cropping the speaker's
head on a face-framed shot, and on an upscaled source it also starts showing.
The curve is asymmetric on purpose: fast in, hold, slow out, which is how a
human operator does it and how it reads as intent rather than drift.

It rides the TRACK path, widening the existing per-frame crop command from
x-only to w/h/x/y, so it composes with the camera trajectory instead of fighting
it. Off by default (``PUNCH_IN=1``).

Beat times prefer transcript punchlines selected by the clip LLM, then snap to
nearby audio peaks. Audio-only detection remains the fallback for older clip
metadata and agent overrides without punchline timestamps.
"""
import os

import numpy as np

SIDE_ENABLED = os.environ.get("SIDE_PUNCH", "0") == "1"
ENABLED = os.environ.get("PUNCH_IN", "0") == "1" or SIDE_ENABLED

# Peak zoom. 1.12 crops 11% off each dimension: visible as intent, still short
# of cutting into a head framed by the TRACK crop.
MAX_ZOOM = float(os.environ.get("PUNCH_IN_ZOOM", "1.12"))
SIDE_MAX_ZOOM = float(os.environ.get("SIDE_PUNCH_ZOOM", "1.35"))
SIDE_SUBJECT_X = float(os.environ.get("SIDE_PUNCH_SUBJECT_X", "0.18"))
MAX_PUNCH_COUNT = int(os.environ.get("MAX_PUNCH_COUNT", "4"))

# Envelope, in seconds: snap in, sit there, drift out.
RISE_SECONDS = 0.25
HOLD_SECONDS = 1.30
FALL_SECONDS = 0.55

# Never punch twice inside this window. Two pushes in quick succession read as a
# glitch, and the second one lands before the first has released.
#
# Audio-envelope resolution used to find beats.
BEAT_WINDOW = 0.2

# A beat must exceed the clip's median loudness by this much of the gap to its
# peak. Low values punch on every syllable; this keeps it to real emphasis.
#
# These two were shipped at 4.0/0.45 and that produced 8.4 punches per minute of
# clip, one every seven seconds. That is not a push on the beat, it is a twitch.
# Swept over 20 corpus clips (31-jul-2026), punches per minute, median and max:
#
#   gap  prom    median  max          gap  prom    median  max
#   4.0  0.45       8.4  11.8        12.0  0.60       2.9   4.6
#   4.0  0.75       2.4   5.8        18.0  0.45       2.9   3.9
#   8.0  0.60       3.4   5.9        18.0  0.60       2.8   3.0
#
# 18.0/0.60 is picked for having the tightest spread, not just the right median:
# a setting whose worst case is 3.0/min never surprises anyone, while 12.0/0.60
# has the same median but can still reach 4.6 on a loud clip. No setting left a
# clip with zero punches.
MIN_GAP_SECONDS = 18.0
# Side captions are a visible layout rhythm, not only a rare camera accent.
# Seven seconds keeps them present throughout a short without constant lateral
# motion. Ordinary punch-ins retain the conservative 18-second cadence above.
SIDE_MIN_GAP_SECONDS = 7.0
BEAT_PROMINENCE = 0.60
SIDE_BEAT_PROMINENCE = 0.45
SEMANTIC_SNAP_SECONDS = 0.8
SEMANTIC_MIN_GAP_SECONDS = 5.0


def _ease(t):
    """Smoothstep on [0, 1]. Linear ramps look mechanical at this duration."""
    t = min(max(t, 0.0), 1.0)
    return t * t * (3.0 - 2.0 * t)


def zoom_curve(n_frames, fps, emphasis_times, max_zoom=None,
               start_offset=0.0):
    """Per-frame zoom factor (1.0 = untouched) for one scene.

    ``emphasis_times`` are absolute seconds; ``start_offset`` is where this
    scene begins, so callers can pass clip-level beats unchanged.
    """
    max_zoom = MAX_ZOOM if max_zoom is None else max_zoom
    zooms = [1.0] * max(0, n_frames)
    if not zooms or max_zoom <= 1.0:
        return zooms

    span = RISE_SECONDS + HOLD_SECONDS + FALL_SECONDS
    for t in emphasis_times:
        local = t - start_offset
        if local <= -span or local >= n_frames / fps:
            continue
        for f in range(max(0, int(local * fps)),
                       min(n_frames, int((local + span) * fps) + 1)):
            dt = f / fps - local
            if dt < 0:
                continue
            if dt < RISE_SECONDS:
                amount = _ease(dt / RISE_SECONDS)
            elif dt < RISE_SECONDS + HOLD_SECONDS:
                amount = 1.0
            elif dt < span:
                amount = 1.0 - _ease(
                    (dt - RISE_SECONDS - HOLD_SECONDS) / FALL_SECONDS)
            else:
                continue
            # Overlapping pushes take the strongest rather than compounding.
            zooms[f] = max(zooms[f], 1.0 + (max_zoom - 1.0) * amount)
    return zooms


def crop_boxes(xs, zooms, crop_w, crop_h, orig_w, orig_h, *,
               subject_x=0.5, subject_xs=None, max_zoom=None):
    """Per-frame (w, h, x, y), zooming about the tracked crop's own centre.

    Keeping the centre fixed is what makes this a push rather than a pan: the
    subject stays put and the frame closes in around them.
    """
    boxes = []
    max_zoom = max_zoom if max_zoom is not None else max(zooms or [1.0])
    subject_x = min(max(float(subject_x), 0.15), 0.85)
    for i, x in enumerate(xs):
        z = zooms[i] if i < len(zooms) else 1.0
        w = int(crop_w / z)
        h = int(crop_h / z)
        w -= w % 2
        h -= h % 2
        w = max(2, min(w, orig_w))
        h = max(2, min(h, orig_h))

        cx = x + crop_w / 2.0
        cy = crop_h / 2.0
        # At rest the tracked subject stays centred. As the punch grows, move
        # the subject toward ``subject_x`` so the opposite side becomes a safe
        # caption zone. The ordinary punch keeps subject_x=.5 and is unchanged.
        strength = (0.0 if max_zoom <= 1.0 else
                    min(1.0, max(0.0, (z - 1.0) / (max_zoom - 1.0))))
        target_x = (subject_xs[i] if subject_xs and i < len(subject_xs)
                    else subject_x)
        target_x = min(max(float(target_x), 0.15), 0.85)
        anchor_x = 0.5 + (target_x - 0.5) * strength
        nx = int(round(cx - w * anchor_x))
        ny = int(round(cy - h / 2.0))
        nx = max(0, min(nx, orig_w - w))
        ny = max(0, min(ny, orig_h - h))
        boxes.append((w, h, nx - (nx % 2), ny - (ny % 2)))
    return boxes


def active_ranges(emphasis_times, duration, span=None):
    """Merged clip-relative ranges occupied by punch-in motion."""
    span = span if span is not None else RISE_SECONDS + HOLD_SECONDS + FALL_SECONDS
    ranges = []
    for raw in sorted(emphasis_times or []):
        start = max(0.0, float(raw))
        end = min(float(duration), start + span)
        if end <= start:
            continue
        if ranges and start <= ranges[-1][1]:
            ranges[-1] = (ranges[-1][0], max(ranges[-1][1], end))
        else:
            ranges.append((start, end))
    return ranges


def alternating_active_ranges(emphasis_times, duration, span=None):
    """Punch ranges paired with the open caption side, starting at right."""
    span = span if span is not None else RISE_SECONDS + HOLD_SECONDS + FALL_SECONDS
    ranges = []
    for index, raw in enumerate(sorted(emphasis_times or [])):
        start = max(0.0, float(raw))
        end = min(float(duration), start + span)
        if end > start:
            ranges.append((start, end, "right" if index % 2 == 0 else "left"))
    return ranges


def alternating_subject_xs(n_frames, fps, emphasis_times, *, start_offset=0.0,
                            left=SIDE_SUBJECT_X, right=None):
    """Per-frame subject target opposite alternating caption zones."""
    right = 1.0 - left if right is None else right
    targets = [0.5] * max(0, n_frames)
    span = RISE_SECONDS + HOLD_SECONDS + FALL_SECONDS
    for index, raw in enumerate(sorted(emphasis_times or [])):
        local = float(raw) - start_offset
        target = left if index % 2 == 0 else right
        start_f = max(0, int(local * fps))
        end_f = min(n_frames, int((local + span) * fps) + 1)
        for frame in range(start_f, end_f):
            targets[frame] = target
    return targets


def sendcmd_lines(boxes, fps, target="crop@c"):
    """sendcmd lines for per-frame w/h/x/y, deduped to change-points.

    Same contract as reframe_v2.dedupe_sendcmd_lines, but four parameters: at
    30fps a 45s clip is 1350 frames and writing every parameter every frame
    makes a command file large enough to slow the filter down.
    """
    lines = []
    prev = None
    for i, box in enumerate(boxes):
        if box == prev:
            continue
        t = i / fps
        w, h, x, y = box
        pw, ph, px, py = prev if prev else (None, None, None, None)
        if w != pw:
            lines.append(f"{t:.4f} {target} w {w};")
        if h != ph:
            lines.append(f"{t:.4f} {target} h {h};")
        if x != px:
            lines.append(f"{t:.4f} {target} x {x};")
        if y != py:
            lines.append(f"{t:.4f} {target} y {y};")
        prev = box
    return lines


def limit_punch_times(times, max_count=None):
    """Evenly limit emphasis timestamps to at most max_count beats."""
    max_count = MAX_PUNCH_COUNT if max_count is None else max_count
    if not times or len(times) <= max_count:
        return times
    indices = np.round(np.linspace(0, len(times) - 1, max_count)).astype(int)
    chosen = sorted(list(dict.fromkeys([times[i] for i in indices])))
    return chosen


def emphasis_times(video_path, duration, window=BEAT_WINDOW,
                   min_gap=None, prominence=None):
    """Seconds where the audio leaps above its own baseline.

    A stand-in for the hook words until the transcript is wired through. Returns
    [] for silent or unreadable audio, which simply means no punches.
    """
    import pipeline.active_speaker as active_speaker

    if min_gap is None:
        min_gap = SIDE_MIN_GAP_SECONDS if SIDE_ENABLED else MIN_GAP_SECONDS
    if prominence is None:
        prominence = SIDE_BEAT_PROMINENCE if SIDE_ENABLED else BEAT_PROMINENCE

    envelope = active_speaker.audio_envelope(video_path, 0.0, duration,
                                             window_s=window)
    if not envelope:
        return []

    values = np.asarray(envelope, dtype=float)
    baseline = float(np.median(values))
    peak = float(values.max())
    if peak - baseline <= 1e-6:
        return []

    threshold = baseline + (peak - baseline) * prominence
    times = []
    last = -1e9
    for i, v in enumerate(values):
        t = i * window
        if v >= threshold and t - last >= min_gap:
            times.append(round(t, 3))
            last = t
    return limit_punch_times(times)


def resolve_emphasis_times(video_path, duration, semantic_times=None,
                           window=BEAT_WINDOW):
    """Prefer semantic timestamps, snapped to audio; fall back to audio beats."""
    cleaned = []
    for raw in semantic_times or []:
        try:
            value = float(raw)
        except (TypeError, ValueError):
            continue
        if np.isfinite(value) and 0.0 <= value < duration:
            cleaned.append(value)

    if not cleaned:
        return emphasis_times(video_path, duration, window=window), "audio"

    import pipeline.active_speaker as active_speaker
    envelope = active_speaker.audio_envelope(
        video_path, 0.0, duration, window_s=window)
    if not envelope:
        snapped = sorted(set(round(value, 3) for value in cleaned))
        return limit_punch_times(snapped), "semantic"

    values = np.asarray(envelope, dtype=float)
    radius = max(1, int(round(SEMANTIC_SNAP_SECONDS / window)))
    snapped = []
    for value in sorted(set(cleaned)):
        centre = int(round(value / window))
        lo = max(0, centre - radius)
        hi = min(len(values), centre + radius + 1)
        if lo >= hi:
            continue
        result = round((lo + int(np.argmax(values[lo:hi]))) * window, 3)
        if not snapped or result - snapped[-1] >= SEMANTIC_MIN_GAP_SECONDS:
            snapped.append(result)
    return limit_punch_times(snapped), "semantic"
