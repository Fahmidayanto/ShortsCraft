import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "backend"))

from dynamic_captions import build_cinematic_plan, render_cinematic
import json

job_dir = r"B:\Project AI video\ShortsCraft\backend\output\56ede197-fb6e-48bb-8014-d4fa9bbe0616"
video_path = os.path.join(job_dir, "hooked_1789792729_56ede197-fb6e-48bb-8014-d4fa9bbe0616_Kalau Lo Lagi Bingung Sama Hidup, Tonton Ini._clip_1.mp4")

with open(os.path.join(job_dir, "agent_transcript_ready.json"), encoding="utf-8") as f:
    transcript = json.load(f)

clip_start = 151.6
clip_end = 169.92

plan = build_cinematic_plan(
    transcript, clip_start, clip_end,
    width=1080, height=1920,
    alignment="bottom", fontsize=52, font_name="Impact",
    font_color="#FFFFFF", highlight_color="#E8FF00",
    border_color="#000000", border_width=6,
    uppercase=True, bg_color="#000000", bg_opacity=0,
    split_ranges=None, side_punch_ranges=None,
    video_path=video_path,
)

# Save plan for inspection
plan_path = os.path.join(job_dir, "cinematic_plan_test.json")
with open(plan_path, "w", encoding="utf-8") as f:
    json.dump(plan, f, ensure_ascii=False, indent=2)
print(f"Plan saved to {plan_path}")

output_path = os.path.join(job_dir, "test_cinematic_render.mp4")
print(f"Rendering to {output_path}...")
ok = render_cinematic(video_path, plan, output_path, timeout=600)
print(f"Render success: {ok}")
