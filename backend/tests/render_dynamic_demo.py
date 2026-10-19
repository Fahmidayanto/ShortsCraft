"""Render a local, transcript-aligned sample without changing a user's job."""
import json
from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from pipeline.dynamic_captions import build_dynamic_plan, video_canvas, write_dynamic_ass
from pipeline.ffmpeg_utils import escape_filter_value
from test_dynamic_captions import transcript

root = Path(__file__).resolve().parents[2]
output = root / "frontend" / "test-results" / "dynamic-subtitles"
output.mkdir(parents=True, exist_ok=True)
fixture = build_dynamic_plan(transcript(), 0, 10)
(output / "fixture.json").write_text(json.dumps(fixture), encoding="utf-8")

if len(sys.argv) > 1:
    source = Path(sys.argv[1]).resolve()
    metadata = next(source.parent.glob("*_metadata.json"))
    data = json.loads(metadata.read_text(encoding="utf-8"))
    clip = data["shorts"][0]
    width, height = video_canvas(str(source))
    start = clip["start"]
    duration = min(10, clip["end"] - start)
    plan = build_dynamic_plan(data["transcript"], start, start + duration, width=width, height=height,
                              font_name="Arial", border_color="#000000")
    ass = output / "dynamic.ass"
    if not write_dynamic_ass(plan, ass):
        raise RuntimeError("Sample contains no captions")
    target = output / "dynamic-subtitle-demo.mp4"
    fonts = escape_filter_value(str(root / "backend" / "fonts"))
    vf = f"ass=filename='{escape_filter_value(str(ass))}':fontsdir='{fonts}'"
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(source),
                    "-t", str(duration), "-vf", vf, "-c:v", "libx264", "-preset", "fast",
                    "-crf", "23", "-c:a", "aac", "-movflags", "+faststart", str(target)], check=True)
    (output / "demo-plan.json").write_text(json.dumps(plan), encoding="utf-8")
    print(target)
else:
    print(output / "fixture.json")
