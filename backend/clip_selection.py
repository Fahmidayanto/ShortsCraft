"""
Pure helpers for the Gemini clip-selection pipeline.

Standard-library only so both main.py and gemini_worker.py can import it and
the logic stays unit-testable without the heavy video dependencies.
"""

import re


_TERMINAL_PUNCTUATION = re.compile(r"[.!?\u2026]+[\"'\)\]\}]*$")
_DANGLING_END_WORDS = {
    # Indonesian
    "agar", "akan", "atau", "bahwa", "bisa", "dalam", "dan", "dari",
    "dengan", "di", "gua", "harus", "karena", "ke", "ketika", "kalau",
    "lu", "maka", "oleh", "sama", "sehingga", "supaya", "tapi", "terhadap",
    "untuk", "yang",
    # English
    "a", "an", "and", "as", "at", "because", "but", "by", "for", "from",
    "if", "in", "into", "of", "or", "so", "that", "the", "then", "to",
    "when", "which", "with",
}


def _normalise_timed_words(words):
    """Return valid words in one internal shape without mutating the input."""
    normalised = []
    for source_index, word in enumerate(words or []):
        text = str(word.get("w", word.get("word", "")) or "").strip()
        if not text:
            continue
        try:
            start = float(word.get("s", word.get("start", 0)))
            end = float(word.get("e", word.get("end", start)))
        except (TypeError, ValueError):
            continue
        if end < start:
            continue
        normalised.append({
            "text": text,
            "start": start,
            "end": end,
            "source_index": source_index,
        })
    return sorted(normalised, key=lambda item: (item["start"], item["end"]))


def _plain_word(text):
    return re.sub(r"[^\w]+", "", str(text or "").lower(), flags=re.UNICODE)


def _normalise_quote(text):
    return " ".join(re.findall(r"\w+", str(text or "").lower(), flags=re.UNICODE))


def quote_is_grounded(quote, source_text):
    """Whether a short LLM quote occurs verbatim after harmless normalisation."""
    needle = _normalise_quote(quote)
    haystack = _normalise_quote(source_text)
    return bool(needle and haystack and needle in haystack)


def _find_quote_span(quote, words, near=None):
    """Locate a grounded quote in timed words, preferring the nearest repeat."""
    quote_tokens = [_plain_word(token) for token in str(quote or "").split()]
    quote_tokens = [token for token in quote_tokens if token]
    timed = _normalise_timed_words(words)
    word_tokens = [_plain_word(word["text"]) for word in timed]
    if not quote_tokens or len(quote_tokens) > len(word_tokens):
        return None

    matches = []
    width = len(quote_tokens)
    for index in range(len(word_tokens) - width + 1):
        if word_tokens[index:index + width] == quote_tokens:
            matches.append((timed[index]["start"], timed[index + width - 1]["end"]))
    if not matches:
        return None
    if near is None:
        return matches[0]
    return min(matches, key=lambda span: min(abs(float(near) - span[0]),
                                             abs(float(near) - span[1])))


def build_semantic_units(words, pause_threshold=0.65):
    """Group timed words into sentence-like units.

    Punctuation is the strongest signal. A meaningful silence gap is the
    fallback for ASR output that omitted punctuation. The returned timestamps
    always come from the real word timings, never estimated character counts.
    """
    timed = _normalise_timed_words(words)
    if not timed:
        return []

    units = []
    current = []
    current_start_index = 0
    for index, word in enumerate(timed):
        if not current:
            current_start_index = index
        current.append(word)
        is_terminal = bool(_TERMINAL_PUNCTUATION.search(word["text"]))
        is_last = index == len(timed) - 1
        next_gap = 0.0 if is_last else max(0.0, timed[index + 1]["start"] - word["end"])
        silence_boundary = not is_last and next_gap >= float(pause_threshold)
        if not (is_terminal or silence_boundary or is_last):
            continue

        if is_terminal:
            boundary_type = "sentence"
        elif silence_boundary:
            boundary_type = "silence"
        else:
            boundary_type = "eof"
        units.append({
            "start": current[0]["start"],
            "end": current[-1]["end"],
            "text": " ".join(item["text"] for item in current),
            "boundary_type": boundary_type,
            "word_start_index": current_start_index,
            "word_end_index": index,
            # Terminal punctuation is a stronger completion signal than a
            # pronoun/preposition word list. The list is only a fallback for a
            # pause/eof boundary where ASR punctuation is absent.
            "ends_dangling": (
                boundary_type != "sentence"
                and _plain_word(current[-1]["text"]) in _DANGLING_END_WORDS
            ),
        })
        current = []
    return units


def resolve_clip_boundaries(start, end, words, video_duration,
                            min_duration=15.0, max_duration=60.0,
                            pause_threshold=0.65,
                            max_lead=0.35, max_tail=0.45):
    """Resolve approximate LLM timestamps to complete semantic units.

    The LLM timestamps are anchors only. A candidate is expanded to contain
    the full sentence-like unit at both edges. If the complete thought cannot
    fit within the requested duration, it is rejected instead of cutting the
    final sentence at an arbitrary word.
    """
    try:
        proposed_start = max(0.0, float(start))
        proposed_end = min(float(video_duration), float(end))
        minimum = max(0.0, float(min_duration))
        maximum = max(minimum, float(max_duration))
    except (TypeError, ValueError):
        return {
            "valid": False, "status": "invalid", "reason": "INVALID_TIMESTAMP",
            "repair_actions": [],
        }
    if proposed_end <= proposed_start:
        return {
            "valid": False, "status": "invalid", "reason": "INVALID_TIMESTAMP",
            "repair_actions": [],
        }

    timed = _normalise_timed_words(words)
    units = build_semantic_units(words, pause_threshold=pause_threshold)
    if not timed or not units:
        return {
            "valid": False, "status": "invalid", "reason": "NO_WORDS",
            "repair_actions": [],
        }

    def containing_unit(anchor):
        for index, unit in enumerate(units):
            if unit["start"] - 1e-6 <= anchor <= unit["end"] + 1e-6:
                return index
        return min(
            range(len(units)),
            key=lambda index: min(abs(anchor - units[index]["start"]),
                                  abs(anchor - units[index]["end"])),
        )

    # The old snapper deliberately placed start a little BEFORE its first word
    # and end a little AFTER its final word. Honour those padding anchors before
    # falling back to a containing unit; overlapping ASR word timings otherwise
    # make a lead-in look like it belongs to the previous sentence.
    upcoming = [
        index for index, unit in enumerate(units)
        if proposed_start <= unit["start"] <= proposed_start + float(max_lead) + 1e-6
    ]
    start_index = upcoming[0] if upcoming else containing_unit(proposed_start)

    completed = [
        index for index, unit in enumerate(units)
        if proposed_end - float(max_tail) - 1e-6 <= unit["end"] <= proposed_end + 1e-6
    ]
    end_index = completed[-1] if completed else containing_unit(proposed_end)
    end_index = max(start_index, end_index)
    actions = []

    def padding_for(first_unit, last_unit):
        content_start = units[first_unit]["start"]
        content_end = units[last_unit]["end"]
        first_word = units[first_unit]["word_start_index"]
        last_word = units[last_unit]["word_end_index"]
        if first_word:
            before_gap = max(0.0, content_start - timed[first_word - 1]["end"])
            lead = min(float(max_lead), before_gap / 2)
        else:
            lead = min(float(max_lead), content_start)
        if last_word + 1 < len(timed):
            after_gap = max(0.0, timed[last_word + 1]["start"] - content_end)
            tail = min(float(max_tail), after_gap / 2)
        else:
            tail = min(float(max_tail), max(0.0, float(video_duration) - content_end))
        return lead, tail

    def padded_duration(first_unit, last_unit):
        lead, tail = padding_for(first_unit, last_unit)
        return (units[last_unit]["end"] + tail
                - (units[first_unit]["start"] - lead))

    # A pause-only unit ending on a connector is not a finished thought. Grow
    # only by whole units for either semantic completion or minimum duration.
    while (units[end_index]["ends_dangling"]
           or padded_duration(start_index, end_index) < minimum - 1e-6):
        if end_index + 1 >= len(units):
            reason = ("DANGLING_END" if units[end_index]["ends_dangling"]
                      else "BELOW_MIN_DURATION")
            return {
                "valid": False, "status": "invalid", "reason": reason,
                "repair_actions": actions,
            }
        was_dangling = units[end_index]["ends_dangling"]
        end_index += 1
        if was_dangling and "dangling_end" not in actions:
            actions.append("dangling_end")
        if not was_dangling and "minimum_duration" not in actions:
            actions.append("minimum_duration")

    # Preserve the ending/payoff. If necessary, discard earlier complete units
    # rather than clamping the ending to an arbitrary word before max_duration.
    while (units[end_index]["end"] - units[start_index]["start"] > maximum
           and start_index < end_index):
        start_index += 1
        if "shift_start_for_duration" not in actions:
            actions.append("shift_start_for_duration")

    content_start = units[start_index]["start"]
    content_end = units[end_index]["end"]
    content_duration = content_end - content_start
    if content_duration > maximum + 1e-6:
        return {
            "valid": False, "status": "invalid", "reason": "DURATION_OVERFLOW",
            "repair_actions": actions,
        }
    lead, tail = padding_for(start_index, end_index)

    resolved_start = max(0.0, content_start - lead)
    resolved_end = min(float(video_duration), content_end + tail)
    if resolved_end - resolved_start > maximum:
        # Padding is optional; spoken content is not. Trim silence before words.
        excess = resolved_end - resolved_start - maximum
        trim_lead = min(lead, excess)
        resolved_start += trim_lead
        excess -= trim_lead
        resolved_end -= min(tail, excess)
    if resolved_end - resolved_start < minimum - 1e-6:
        return {
            "valid": False, "status": "invalid", "reason": "BELOW_MIN_DURATION",
            "repair_actions": actions,
        }

    if (abs(resolved_start - proposed_start) > 1e-3
            or abs(resolved_end - proposed_end) > 1e-3):
        actions.insert(0, "semantic_boundary")

    return {
        "valid": True,
        "status": "repaired" if actions else "valid",
        "reason": None,
        "start": round(resolved_start, 3),
        "end": round(resolved_end, 3),
        "repair_actions": actions,
        "opening_text": units[start_index]["text"],
        "closing_text": units[end_index]["text"],
    }


def resolve_short_candidates(shorts, words, video_duration,
                             min_duration=15.0, max_duration=60.0,
                             pause_threshold=0.65,
                             max_lead=0.35, max_tail=0.45,
                             window_text_by_id=None):
    """Resolve, validate, and filter LLM candidates independently."""
    valid_shorts = []
    diagnostics = []
    window_text_by_id = window_text_by_id or {}

    for index, source in enumerate(shorts or []):
        clip = dict(source)
        original_start = clip.get("start")
        original_end = clip.get("end")

        if clip.get("complete_thought") is False:
            result = {
                "valid": False, "status": "invalid", "reason": "INCOMPLETE_THOUGHT",
                "repair_actions": [],
            }
        else:
            source_text = window_text_by_id.get(str(clip.get("source_window_id") or ""))
            ungrounded = False
            if source_text:
                for field in ("opening_quote", "closing_quote"):
                    quote = clip.get(field)
                    if quote and not quote_is_grounded(quote, source_text):
                        ungrounded = True
                        break
            if ungrounded:
                result = {
                    "valid": False, "status": "invalid", "reason": "QUOTE_NOT_GROUNDED",
                    "repair_actions": [],
                }
            else:
                anchor_start = original_start
                anchor_end = original_end
                quote_aligned = False
                if clip.get("opening_quote"):
                    span = _find_quote_span(
                        clip["opening_quote"], words, near=original_start,
                    )
                    if span:
                        anchor_start = span[0]
                        quote_aligned = True
                if clip.get("closing_quote"):
                    span = _find_quote_span(
                        clip["closing_quote"], words, near=original_end,
                    )
                    if span:
                        anchor_end = span[1]
                        quote_aligned = True
                result = resolve_clip_boundaries(
                    anchor_start, anchor_end, words, video_duration,
                    min_duration=min_duration, max_duration=max_duration,
                    pause_threshold=pause_threshold,
                    max_lead=max_lead, max_tail=max_tail,
                )
                if quote_aligned and result.get("valid"):
                    result["repair_actions"] = [
                        "quote_alignment",
                        *[action for action in result["repair_actions"]
                          if action != "quote_alignment"],
                    ]
                    result["status"] = "repaired"

        diagnostic = {
            "candidate_index": index,
            "source_window_id": clip.get("source_window_id"),
            "original_start": original_start,
            "original_end": original_end,
            **result,
        }
        diagnostics.append(diagnostic)
        if not result.get("valid"):
            continue

        clip["start"] = result["start"]
        clip["end"] = result["end"]
        valid_shorts.append(clip)

    return valid_shorts, diagnostics

# USD per 1M tokens (input, output incl. thinking), from ai.google.dev pricing and provider pricing.
MODEL_PRICES = {
    "gemini-3.5-flash": (1.50, 9.00),
    "gemini-3.1-flash-lite": (0.25, 1.50),
    "gemini-3-flash-preview": (0.50, 3.00),
    "gemini-2.5-flash-lite": (0.10, 0.40),
    "gemini-2.5-flash": (0.30, 2.50),
    "gemini-2.0-flash": (0.10, 0.40),  # deprecated (shut down 2026-06-01)
    # Zhipu AI / GLM
    "glm-5": (0.10, 0.10),
    "glm-4": (0.10, 0.10),
    # Moonshot AI / Kimi
    "kimi": (0.15, 0.30),
    "moonshot": (0.15, 0.30),
    # DeepSeek
    "deepseek-chat": (0.14, 0.28),
    "deepseek-reasoner": (0.55, 2.19),
    "deepseek": (0.14, 0.28),
    # Alibaba / Qwen
    "qwen": (0.15, 0.30),
    # OpenAI
    "gpt-4o-mini": (0.15, 0.60),
    "gpt-4o": (2.50, 10.00),
    "gpt-4": (2.50, 10.00),
    # Meta / Llama
    "llama": (0.10, 0.10),
}


def lookup_model_prices(model_name):
    """Longest-prefix match against MODEL_PRICES; None if unknown."""
    name = str(model_name or "").lower()
    best_key = None
    for key in MODEL_PRICES:
        if name.startswith(key) and (best_key is None or len(key) > len(best_key)):
            best_key = key
    return MODEL_PRICES[best_key] if best_key else None


def clip_count_targets(n_windows):
    """How many clips to ask the detail pass for, given the shortlist size.

    Measured on prod 3-ago-2026: 408 of 429 jobs (95%) delivered 3 clips or
    fewer, the mode being ONE, while the prompt was free to return one per
    shortlisted window. Users who received 1-3 clips came back a second day
    0.4% of the time; those who received 4-9 came back 16.1% — so the clip
    count, not the clip quality, is what the retention curve hangs on.

    The old prompt biased hard the other way ("prefer one great clip per
    candidate window") and handed the model two unbounded licences to drop
    clips (the 2-second rule and STANDS ALONE both end in "or skip it"), with
    no floor to stop it collapsing to a single clip. This puts a floor and a
    realistic ceiling on it instead.

    ``CLIP_TARGET_MIN`` / ``CLIP_TARGET_MAX`` override both for A/B runs
    without a deploy (the reframe-testing harness drives them).
    """
    import os

    n = max(1, int(n_windows or 1))
    # Floor grows with the material: 3 windows -> 3, 5 -> 4, 10+ -> 6.
    low = max(2, min(6, n // 2 + 2))
    # Ceiling allows a rich window to yield more than one without inviting padding.
    high = min(12, max(4, n * 2))
    low = min(low, high)

    def _override(name, current):
        raw = os.environ.get(name)
        if not raw:
            return current
        try:
            return max(1, int(raw))
        except ValueError:
            return current

    low = _override("CLIP_TARGET_MIN", low)
    high = _override("CLIP_TARGET_MAX", high)
    return low, max(low, high)


def trim_to_best(shorts, max_clips):
    """Cut an over-long detail-pass result down to ``max_clips`` BY SCORE.

    The detail pass hands its clips back in transcript order, batch after
    batch, so slicing the list keeps the EARLIEST clips rather than the best
    ones. On a 9-minute walkthrough that quietly threw away everything past
    minute three: the model proposed clips across the whole video, and the
    ones covering the demo, the MCP walkthrough and the close were the tail
    that got dropped. Worse, the failure scales the wrong way — the more
    generous the model is, the more of the video disappears.

    That sabotages the windowing: get_viral_clips builds scoring windows
    precisely because "a single call over the whole transcript clusters picks
    near the start", and a positional slice puts the clustering right back.

    Ranking is by ``predicted_score`` (the detail prompt already asks for it,
    and nothing else was reading it here). Ties keep transcript order, and the
    survivors come back in transcript order too, so clip numbering still runs
    front to back the way every caller downstream expects.
    """
    max_clips = max(1, int(max_clips or 1))
    if len(shorts) <= max_clips:
        return list(shorts)

    def score(item):
        try:
            return float(item[1].get("predicted_score") or 0)
        except (TypeError, ValueError, AttributeError):
            return 0.0

    indexed = list(enumerate(shorts))
    best = sorted(indexed, key=score, reverse=True)[:max_clips]
    return [item for _, item in sorted(best, key=lambda pair: pair[0])]


def clip_duration_bounds():
    """The clip length band (seconds) the selection prompts and word-snapping
    enforce. ``CLIP_MIN_SECONDS`` / ``CLIP_MAX_SECONDS`` override the classic
    15-60 — set per job by /api/process when the user asks for a specific
    length, or by hand for A/B runs. Values are clamped to platform-sane
    limits and re-ordered so bad input degrades instead of breaking the job.
    """
    import os

    def _read(name, default):
        try:
            return float(os.environ.get(name, ""))
        except ValueError:
            return default

    lo = _read("CLIP_MIN_SECONDS", 15.0)
    hi = _read("CLIP_MAX_SECONDS", 60.0)
    lo = min(max(lo, 5.0), 175.0)
    hi = min(max(hi, 10.0), 180.0)
    if hi < lo + 5.0:  # keep a real band: degenerate ranges starve the model
        hi = min(180.0, lo + 5.0)
    return round(lo, 3), round(hi, 3)


def compact_words(words, precision=2):
    """Round word timestamps for prompts — full float precision wastes tokens."""
    return [
        {
            "w": w.get("w", ""),
            "s": round(float(w.get("s", 0)), precision),
            "e": round(float(w.get("e", 0)), precision),
        }
        for w in words
    ]


def build_transcript_windows(transcript_result, video_duration,
                             window_seconds=90, overlap_seconds=30):
    """
    Build scoring windows aligned to Whisper segment boundaries, so a sentence
    (and usually a viral moment) is never cut in half mid-window. Windows grow
    segment by segment to roughly window_seconds (up to 1.25x for the closing
    segment) and the next window starts ~overlap_seconds before the previous
    end, also snapped to a segment start.
    """
    segments = []
    for segment in transcript_result.get("segments", []):
        text = str(segment.get("text") or "").strip()
        if not text:
            continue
        segments.append((float(segment.get("start", 0)), float(segment.get("end", 0)), text))

    windows = []
    window_index = 1
    i = 0
    n = len(segments)
    while i < n:
        w_start = segments[i][0]
        j = i
        # Extend while the NEXT segment still fits within a tolerant cap, so the
        # window closes on a segment boundary near window_seconds.
        while j + 1 < n and segments[j + 1][1] - w_start <= window_seconds * 1.25:
            j += 1
            if segments[j][1] - w_start >= window_seconds:
                break
        w_end = segments[j][1]
        windows.append({
            "id": f"window_{window_index:03d}",
            "start": round(w_start, 3),
            "end": round(w_end, 3),
            "text": " ".join(seg[2] for seg in segments[i:j + 1]),
        })
        window_index += 1

        if j >= n - 1:
            break
        # Next window starts at the first segment beginning after (end - overlap),
        # but always makes progress.
        target = w_end - overlap_seconds
        k = i + 1
        while k <= j and segments[k][0] < target:
            k += 1
        i = max(k, i + 1)

    if not windows:
        windows.append({
            "id": "window_001",
            "start": 0.0,
            "end": round(float(video_duration), 3),
            "text": str(transcript_result.get("text", "") or ""),
        })
    return windows


def snap_clip_to_words(start, end, words, video_duration,
                       min_duration=15.0, max_duration=60.0,
                       search_window=1.5, max_lead=0.35, max_tail=0.45):
    """
    Snap Gemini-proposed clip boundaries onto real word boundaries plus a bit
    of the surrounding silence. LLMs are bad at millisecond arithmetic; the
    word-level timestamps are ground truth, so cuts land in pauses instead of
    mid-word.

    words: [{'w','s','e'}, ...] for the whole video, sorted by start.
    Returns (start, end); falls back to the input if no words are nearby or
    snapping cannot satisfy the duration bounds.
    """
    original = (round(float(start), 3), round(float(end), 3))
    if not words:
        return original

    starts = [float(w.get("s", 0)) for w in words]
    ends = [float(w.get("e", 0)) for w in words]

    # START: snap to the nearest word start, then lead into the silence before it.
    new_start = float(start)
    candidates = [s for s in starts if abs(s - new_start) <= search_window]
    if candidates:
        word_start = min(candidates, key=lambda s: abs(s - new_start))
        prev_ends = [e for e in ends if e <= word_start]
        if prev_ends:
            gap = max(0.0, word_start - max(prev_ends))
            lead = min(max_lead, gap / 2)
        else:
            lead = max_lead
        new_start = max(0.0, word_start - lead)

    # END: snap to the nearest word end, then trail into the silence after it.
    new_end = float(end)
    candidates = [e for e in ends if abs(e - new_end) <= search_window]
    if candidates:
        word_end = min(candidates, key=lambda e: abs(e - new_end))
        next_starts = [s for s in starts if s >= word_end]
        if next_starts:
            gap = max(0.0, min(next_starts) - word_end)
            tail = min(max_tail, gap / 2)
        else:
            tail = max_tail
        new_end = min(float(video_duration), word_end + tail)

    # Repair duration bounds while staying on word boundaries.
    if new_end - new_start < min_duration:
        target = new_start + min_duration
        later = sorted(e for e in ends if e >= target)
        if later and later[0] - new_start <= max_duration:
            new_end = min(float(video_duration), later[0] + 0.2)
        else:
            return original
    if new_end - new_start > max_duration:
        target = new_start + max_duration
        earlier = [e for e in ends if new_start < e <= target]
        new_end = (max(earlier) + 0.2) if earlier else target
        new_end = min(new_end, new_start + max_duration, float(video_duration))

    if new_end <= new_start or new_end - new_start < min_duration:
        return original
    return (round(new_start, 3), round(new_end, 3))
