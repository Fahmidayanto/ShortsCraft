import pytest
from pathlib import Path
import sys

# Ensure backend directory is in sys.path
backend_dir = Path(__file__).resolve().parents[1]
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from pipeline.dynamic_captions import build_neon_scribble_plan


def make_sample_transcript(num_phrases=5):
    """Generate a transcript with phrases of 3 words each to test all presets."""
    sample_phrases = [
        ["So", "to", "shift"],          # phrase 0 -> Preset 0 ("s-loop")
        ["we", "need", "go"],           # phrase 1 -> Preset 1 ("rollercoaster-dashed")
        ["out", "into", "public"],      # phrase 2 -> Preset 2 ("spiral-wave")
        ["tell", "people", "why"],      # phrase 3 -> Preset 3 ("inline-glow")
        ["care", "about", "farming"],   # phrase 4 -> Preset 4 ("multiline-stack")
    ]
    words = []
    current_time = 0.0
    for p_idx in range(num_phrases):
        tokens = sample_phrases[p_idx % len(sample_phrases)]
        for w_idx, token in enumerate(tokens):
            start = current_time
            end = current_time + 0.35
            words.append({"word": " " + token, "start": start, "end": end})
            current_time = end + 0.05
        current_time += 0.3  # pause between phrases to split cleanly

    return {"segments": [{"words": words}]}


def test_neon_scribble_valid_plan_structure():
    """Test that build_neon_scribble_plan produces a valid plan structure."""
    transcript = make_sample_transcript(5)
    plan = build_neon_scribble_plan(transcript, 0, 15, width=1080, height=1920, fontsize=84)

    assert plan["width"] == 1080
    assert plan["height"] == 1920
    assert plan["styleMode"] == "neon_scribble"
    assert plan["fontFamily"] == "Outfit"
    assert isinstance(plan["phrases"], list)
    assert len(plan["phrases"]) >= 5


def test_neon_scribble_five_presets_cycle():
    """Test that the 5 viral presets cycle properly per phrase_idx % 5 with exact attributes."""
    transcript = make_sample_transcript(5)
    plan = build_neon_scribble_plan(transcript, 0, 15, width=1080, height=1920, fontsize=84)

    phrases = plan["phrases"]
    assert len(phrases) >= 5

    # Preset 0: Signature S-Ribbon ("s-loop")
    p0 = phrases[0]
    assert p0["variant"] == "s-loop"
    assert p0["scribbleType"] == "s-loop"
    assert p0["scribbleColor"] == "#00F5D4"
    assert p0["hasBadge"] is False
    assert p0["isDashed"] is False
    # All words: Outfit bold white (#FFFFFF)
    for w in p0["words"]:
        assert w["font"] == "Outfit"
        assert w["styleVariant"] == "regular"
        assert w["color"] == "#FFFFFF"
        assert w["lineIndex"] == 0

    # Preset 1: Rollercoaster Dashed ("rollercoaster-dashed")
    p1 = phrases[1]
    assert p1["variant"] == "rollercoaster-dashed"
    assert p1["scribbleType"] == "rollercoaster-dashed"
    assert p1["scribbleColor"] == "#22C55E"
    assert p1["hasBadge"] is False
    assert p1["isDashed"] is True
    # Regular words: Outfit white; 1 keyword: Caveat cyan (#00F5D4)
    script_words_p1 = [w for w in p1["words"] if w["styleVariant"] == "script"]
    regular_words_p1 = [w for w in p1["words"] if w["styleVariant"] == "regular"]
    assert len(script_words_p1) == 1
    assert script_words_p1[0]["font"] == "Caveat"
    assert script_words_p1[0]["color"] == "#00F5D4"
    for w in regular_words_p1:
        assert w["font"] == "Outfit"
        assert w["color"] == "#FFFFFF"

    # Preset 2: Spiral Wave + Badge ("spiral-wave")
    p2 = phrases[2]
    assert p2["variant"] == "spiral-wave"
    assert p2["scribbleType"] == "spiral-wave"
    assert p2["scribbleColor"] == "#00F5D4"
    assert p2["hasBadge"] is True
    assert p2["isDashed"] is False
    # Regular words: Outfit white; 1 keyword: Caveat green (#22C55E)
    script_words_p2 = [w for w in p2["words"] if w["styleVariant"] == "script"]
    regular_words_p2 = [w for w in p2["words"] if w["styleVariant"] == "regular"]
    assert len(script_words_p2) == 1
    assert script_words_p2[0]["font"] == "Caveat"
    assert script_words_p2[0]["color"] == "#22C55E"
    for w in regular_words_p2:
        assert w["font"] == "Outfit"
        assert w["color"] == "#FFFFFF"

    # Preset 3: Inline Script Glow ("inline-glow")
    p3 = phrases[3]
    assert p3["variant"] == "inline-glow"
    assert p3["scribbleType"] is None
    assert p3["scribbleColor"] is None
    assert p3["hasBadge"] is False
    assert p3["isDashed"] is False
    # Mix of Outfit white, Caveat cyan (#00F5D4), and Caveat green (#22C55E)
    p3_fonts = {w["font"] for w in p3["words"]}
    p3_colors = {w["color"] for w in p3["words"]}
    assert "Outfit" in p3_fonts
    assert "Caveat" in p3_fonts
    assert "#FFFFFF" in p3_colors
    assert "#00F5D4" in p3_colors
    assert "#22C55E" in p3_colors

    # Preset 4: Multi-line Stack ("multiline-stack")
    p4 = phrases[4]
    assert p4["variant"] == "multiline-stack"
    assert p4["scribbleType"] is None
    assert p4["scribbleColor"] is None
    assert p4["hasBadge"] is False
    assert p4["isDashed"] is False
    # Two lines of text (lineIndex 0 and 1)
    line_indices = [w["lineIndex"] for w in p4["words"]]
    assert 0 in line_indices
    assert 1 in line_indices
    # Key script word in Caveat cyan
    script_words_p4 = [w for w in p4["words"] if w["styleVariant"] == "script"]
    assert len(script_words_p4) == 1
    assert script_words_p4[0]["font"] == "Caveat"
    assert script_words_p4[0]["color"] == "#00F5D4"


def test_neon_scribble_word_dict_metadata():
    """Verify that every word dict has required metadata and font sizing."""
    transcript = make_sample_transcript(5)
    fs = 84
    plan = build_neon_scribble_plan(transcript, 0, 15, width=1080, height=1920, fontsize=fs)

    for p in plan["phrases"]:
        assert "variant" in p
        assert "scribbleType" in p
        assert "scribbleColor" in p
        assert "hasBadge" in p
        assert "isDashed" in p

        for w in p["words"]:
            assert "styleVariant" in w
            assert w["styleVariant"] in ("script", "regular")
            assert "font" in w
            assert w["font"] in ("Caveat", "Outfit")
            assert "color" in w
            assert "fontSize" in w
            assert isinstance(w["fontSize"], int)
            assert "lineIndex" in w
            assert w["lineIndex"] in (0, 1)

            # Check sizing formula: Caveat = int(round(fs * 1.25)), Outfit = int(round(fs))
            if w["styleVariant"] == "script":
                assert w["font"] == "Caveat"
                assert w["fontSize"] == int(round(fs * 1.25))
            else:
                assert w["font"] == "Outfit"
                assert w["fontSize"] == int(round(fs))


def test_neon_scribble_side_punch_safety():
    """Verify that phrases in side_punch_ranges are properly placed in side zones without collision."""
    transcript = make_sample_transcript(2)
    plan = build_neon_scribble_plan(
        transcript, 0, 5,
        width=1080, height=1920,
        side_punch_ranges=[(0, 1.5, "left"), (1.5, 3.0, "right")]
    )

    phrases = plan["phrases"]
    assert len(phrases) >= 2
    # Phrase 0 should be on the left side
    assert phrases[0]["captionSide"] == "left"
    for w in phrases[0]["words"]:
        assert w["x"] < 1080 * 0.50  # placed safely on the left half

    # Phrase 1 should be on the right side
    assert phrases[1]["captionSide"] == "right"
    for w in phrases[1]["words"]:
        assert w["x"] > 1080 * 0.50  # placed safely on the right half


def _cue(start=0.0, duration=3.0):
    return {
        "id": "cue_1",
        "template": "checklist_steps",
        "mode": "cutaway",
        "start_offset": start,
        "duration": duration,
        "theme": "warm_light",
        "data": {},
    }


def test_motion_cue_overlap_detection():
    """The cue window is clip-relative and only counts a real overlap."""
    from pipeline.dynamic_captions import _cue_covers_range

    cue = _cue(start=2.0, duration=3.0)  # covers 2.0s - 5.0s
    assert _cue_covers_range([cue], 2.5, 4.0) is True
    assert _cue_covers_range([cue], 1.0, 2.2) is True
    assert _cue_covers_range([cue], 5.5, 6.0) is False
    assert _cue_covers_range([cue], 0.0, 1.5) is False
    assert _cue_covers_range([], 0.0, 5.0) is False
    assert _cue_covers_range(None, 0.0, 5.0) is False


def test_neon_scribble_caption_leaves_head_band_during_motion_cue():
    """A cue owns the upper band, so the caption drops to the subtitle band."""
    transcript = make_sample_transcript(5)

    top_plan = build_neon_scribble_plan(
        transcript, 0, 15, width=1080, height=1920, alignment="top", fontsize=84
    )
    assert top_plan["phrases"][0]["words"][0]["y"] < 1920 * 0.30

    cue_plan = build_neon_scribble_plan(
        transcript, 0, 15, width=1080, height=1920, alignment="top", fontsize=84,
        motion_cues=[{**_cue(start=0.0, duration=3.0), "mode": "overlay_card"}],
    )
    for phrase in cue_plan["phrases"][:3]:
        assert phrase["captionSide"] is None
        assert phrase["verticalSlot"] == "bottom"
        for word in phrase["words"]:
            assert word["y"] >= 1920 * 0.68


def test_neon_scribble_side_punch_dropped_during_motion_cue():
    """The head slot is abandoned while a cue plays."""
    transcript = make_sample_transcript(2)
    side_ranges = [(0, 1.5, "left"), (1.5, 3.0, "right")]

    side_plan = build_neon_scribble_plan(
        transcript, 0, 5, width=1080, height=1920, side_punch_ranges=side_ranges
    )
    assert side_plan["phrases"][0]["captionSide"] == "left"

    cue_plan = build_neon_scribble_plan(
        transcript, 0, 5, width=1080, height=1920, side_punch_ranges=side_ranges,
        motion_cues=[{**_cue(start=0.0, duration=3.0), "mode": "overlay_card"}],
    )
    for phrase in cue_plan["phrases"]:
        assert phrase["captionSide"] is None
        assert phrase["verticalSlot"] == "bottom"
        for word in phrase["words"]:
            assert word["y"] >= 1920 * 0.68
            assert abs(word["x"] - 1080 * 0.50) < 1080 * 0.20
