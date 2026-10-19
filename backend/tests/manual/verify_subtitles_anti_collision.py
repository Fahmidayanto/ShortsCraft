"""Mathematical collision verification test for subtitle presets.

Tests build_slime_drip_plan and build_beveled_cutout_plan across diverse
word counts, phrase lengths, side-punch, and centered layouts to guarantee 0 collisions.
"""
import sys
import os

# Add backend directory to sys.path
backend_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from pipeline.dynamic_captions import (
    build_slime_drip_plan,
    build_beveled_cutout_plan,
    build_dynamic_plan,
    build_cinematic_plan,
    build_neon_scribble_plan,
)


def _check_plan_collisions(plan, label=""):
    """Returns list of detected collisions in a DynamicCaptionPlan."""
    width = float(plan.get("width", 1080))
    height = float(plan.get("height", 1920))
    unit = min(width / 1080.0, height / 1920.0)

    collisions = []
    for p_idx, phrase in enumerate(plan.get("phrases", [])):
        words = phrase.get("words", [])
        n_words = len(words)
        if n_words <= 1:
            continue
        for i in range(n_words):
            for j in range(i + 1, n_words):
                w_a = words[i]
                w_b = words[j]

                wa_x, wa_y = float(w_a["x"]), float(w_a["y"])
                wb_x, wb_y = float(w_b["x"]), float(w_b["y"])
                wa_w, wb_w = float(w_a["width"]), float(w_b["width"])
                wa_fs = float(w_a.get("fontSize", 96))
                wb_fs = float(w_b.get("fontSize", 96))
                max_fs = max(wa_fs, wb_fs)

                dx = abs(wb_x - wa_x)
                dy = abs(wb_y - wa_y)

                horiz_overlap = dx < ((wa_w + wb_w) / 2.0 + 8.0 * unit)
                vert_overlap = dy < (max_fs * 0.90)

                if horiz_overlap and vert_overlap:
                    collisions.append({
                        "phrase_idx": p_idx,
                        "word_a": w_a["text"],
                        "word_b": w_b["text"],
                        "dx": dx,
                        "dy": dy,
                        "min_dx": (wa_w + wb_w) / 2.0 + 8.0 * unit,
                        "min_dy": max_fs * 0.90,
                    })
    return collisions


def run_tests():
    test_cases = [
        # 1 word
        {"segments": [{"words": [{"word": "HALO", "start": 0.0, "end": 0.5}]}]},
        # 2 words
        {"segments": [{"words": [
            {"word": "UANG", "start": 0.0, "end": 0.4},
            {"word": "HABIS", "start": 0.4, "end": 0.9}
        ]}]},
        # 3 words
        {"segments": [{"words": [
            {"word": "HANCURKAN", "start": 0.0, "end": 0.4},
            {"word": "HIDUP", "start": 0.4, "end": 0.7},
            {"word": "LU", "start": 0.7, "end": 1.1},
        ]}]},
        # 4 words
        {"segments": [{"words": [
            {"word": "JANGAN", "start": 0.0, "end": 0.3},
            {"word": "SAMPAI", "start": 0.3, "end": 0.6},
            {"word": "RUGI", "start": 0.6, "end": 0.9},
            {"word": "BESAR", "start": 0.9, "end": 1.3},
        ]}]},
        # Very long words
        {"segments": [{"words": [
            {"word": "MEMPERTANGGUNGJAWABKAN", "start": 0.0, "end": 0.7},
            {"word": "KETIDAKSESUAIAN", "start": 0.7, "end": 1.4},
            {"word": "FINANSIAL", "start": 1.4, "end": 2.0},
        ]}]},
    ]

    total_checked = 0
    total_collisions = 0

    builders = [
        ("slime_drip", build_slime_drip_plan),
        ("beveled_cutout", build_beveled_cutout_plan),
        ("dynamic", build_dynamic_plan),
        ("cinematic_split", build_cinematic_plan),
        ("neon_scribble", build_neon_scribble_plan),
    ]

    for builder_name, builder_fn in builders:
        for idx, tc in enumerate(test_cases):
            transcript = tc
            n_words = len(tc["segments"][0]["words"])

            # Test 1: Centered layout (side=False)
            plan_centered = builder_fn(
                transcript, 0.0, 3.0, width=1080, height=1920
            )
            col_centered = _check_plan_collisions(plan_centered, f"{builder_name}_tc{idx}_centered")
            total_checked += 1
            if col_centered:
                print(f"FAILED: {builder_name} case {idx} (centered) has {len(col_centered)} collisions: {col_centered}")
                total_collisions += len(col_centered)
            else:
                print(f"PASSED: {builder_name} case {idx} (centered, {n_words} words) - 0 collisions")

            # Test 2: Side punch layout (left pocket)
            plan_side_left = builder_fn(
                transcript, 0.0, 3.0, width=1080, height=1920,
                side_punch_ranges=[{"start": 0.0, "end": 3.0, "layout": "side_punch_left"}]
            )
            col_side_left = _check_plan_collisions(plan_side_left, f"{builder_name}_tc{idx}_side_left")
            total_checked += 1
            if col_side_left:
                print(f"FAILED: {builder_name} case {idx} (side_left) has {len(col_side_left)} collisions: {col_side_left}")
                total_collisions += len(col_side_left)
            else:
                print(f"PASSED: {builder_name} case {idx} (side_left, {n_words} words) - 0 collisions")

            # Test 3: Side punch layout (right pocket)
            plan_side_right = builder_fn(
                transcript, 0.0, 3.0, width=1080, height=1920,
                side_punch_ranges=[{"start": 0.0, "end": 3.0, "layout": "side_punch_right"}]
            )
            col_side_right = _check_plan_collisions(plan_side_right, f"{builder_name}_tc{idx}_side_right")
            total_checked += 1
            if col_side_right:
                print(f"FAILED: {builder_name} case {idx} (side_right) has {len(col_side_right)} collisions: {col_side_right}")
                total_collisions += len(col_side_right)
            else:
                print(f"PASSED: {builder_name} case {idx} (side_right, {n_words} words) - 0 collisions")

    print("\n" + "=" * 50)
    print(f"TOTAL TEST CONFIGURATIONS TESTED: {total_checked}")
    print(f"TOTAL COLLISION DETECTIONS: {total_collisions}")
    print("=" * 50)

    if total_collisions == 0:
        print("ALL TESTS PASSED: 0 COLLISIONS GUARANTEED!")
        return True
    else:
        print(f"TESTS FAILED WITH {total_collisions} COLLISIONS!")
        return False


if __name__ == "__main__":
    success = run_tests()
    sys.exit(0 if success else 1)
