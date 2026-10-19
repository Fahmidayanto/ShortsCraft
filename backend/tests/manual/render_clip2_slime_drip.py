"""Renders clip 2 with slime_drip preset and hook_config, then extracts verification frames."""
import sys
import os
import json
import subprocess

# Ensure backend in sys.path
backend_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from pipeline.dynamic_captions import build_slime_drip_plan, render_slime_drip

def main():
    job_dir = r"B:\Project AI video\ShortsCraft\backend\output\aee7265f-ef91-4d91-a64f-03bc925f91a0"
    video_path = os.path.join(job_dir, "5_Kesalahan_Uang_Yang_Bisa_Menghancurkan_Hidup_Lu_clip_2.mp4")
    output_path = os.path.join(job_dir, "test_rendered_slime_drip_clip_2.mp4")
    metadata_path = os.path.join(job_dir, "5_Kesalahan_Uang_Yang_Bisa_Menghancurkan_Hidup_Lu_metadata.json")
    layout_path = os.path.join(job_dir, "5_Kesalahan_Uang_Yang_Bisa_Menghancurkan_Hidup_Lu_clip_2.mp4.layout.json")

    with open(metadata_path, "r", encoding="utf-8") as f:
        meta = json.load(f)

    with open(layout_path, "r", encoding="utf-8") as f:
        layout_data = json.load(f)

    clip_data = meta["shorts"][1]
    clip_start = float(clip_data.get("start", 188.26))
    clip_end = float(clip_data.get("end", 205.48))
    transcript = meta.get("transcript", {})

    side_punch_ranges = [r for r in layout_data.get("ranges", []) if "side_punch" in r.get("layout", "")]
    hook_config = clip_data.get("viral_hook_text") or clip_data.get("hook")

    print(f"Building slime_drip plan for clip 2 ({clip_start}s to {clip_end}s)...")
    plan = build_slime_drip_plan(
        transcript,
        clip_start,
        clip_end,
        width=1080,
        height=1920,
        alignment="bottom",
        fontsize=96,
        font_name="Rubik Wet Paint",
        font_color="#FB740C",
        highlight_color="#FFD304",
        border_color="#000000",
        border_width=8,
        uppercase=True,
        side_punch_ranges=side_punch_ranges,
        video_path=video_path,
    )

    print(f"Plan built: {len(plan['phrases'])} phrases.")
    for idx, p in enumerate(plan["phrases"]):
        words_str = " ".join([w["text"] for w in p["words"]])
        coords_str = ", ".join([f"({w['x']}, {w['y']})" for w in p["words"]])
        print(f"  Phrase {idx} [{p['startMs']}ms-{p['endMs']}ms] side={p.get('captionSide')}: '{words_str}' -> {coords_str}")

    print("\nRendering via Remotion Service...")
    success = render_slime_drip(
        plan,
        video_path,
        output_path,
        timeout=1800,
        hook_config=hook_config,
    )

    if not success or not os.path.exists(output_path):
        print(f"ERROR: Rendering failed! File not found at {output_path}")
        return False

    print(f"Render SUCCESS! Output: {output_path} ({os.path.getsize(output_path)} bytes)")

    # Extract sample frames to scratch dir
    scratch_dir = r"C:\Users\fahmi\.gemini\antigravity\brain\14598e45-0d98-407e-a841-4cad71df6493\scratch"
    os.makedirs(scratch_dir, exist_ok=True)

    # Sample timestamps in seconds:
    # 1.5s -> during hook + side punch right ("KESALAHAN KEDUA")
    # 5.0s -> during hook + centered phrase
    # 8.2s -> side punch left phrase
    # 13.0s -> late phrase
    timestamps = [1.5, 5.0, 8.2, 13.0]
    frame_paths = []
    for ts in timestamps:
        out_frame = os.path.join(scratch_dir, f"clip2_slime_drip_{ts:.1f}s.jpg")
        cmd = [
            "ffmpeg", "-y", "-ss", str(ts), "-i", output_path,
            "-vframes", "1", "-q:v", "2", out_frame
        ]
        subprocess.run(cmd, capture_output=True, check=True)
        print(f"Extracted frame at {ts}s -> {out_frame}")
        frame_paths.append(out_frame)

    print("\nAll frames successfully extracted to scratch directory!")
    return True


if __name__ == "__main__":
    ok = main()
    sys.exit(0 if ok else 1)

