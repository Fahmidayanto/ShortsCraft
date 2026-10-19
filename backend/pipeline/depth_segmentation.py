"""Depth matting and Behind-The-Subject caption compositing engine.

Generates foreground subject alpha masks and composites giant typography
behind the speaker using FFmpeg's native `maskedmerge` filter.
"""

import os
import subprocess
import tempfile
from typing import Dict, List, Optional, Tuple, Any

try:
    import cv2
    import numpy as np
    HAS_CV2 = True
except ImportError:
    HAS_CV2 = False
    cv2 = None
    np = None


def is_mediapipe_available() -> bool:
    """Check if mediapipe is available in runtime."""
    try:
        import mediapipe as mp
        return hasattr(mp.solutions, 'selfie_segmentation')
    except Exception:
        return False


def generate_subject_mask(
    video_path: str,
    output_mask_path: str,
    start_sec: float = 0.0,
    end_sec: Optional[float] = None,
    threshold: float = 0.5,
    max_fps: float = 30.0
) -> bool:
    """Extract a grayscale subject mask (white = person, black = background).

    Uses MediaPipe Selfie Segmentation if available; otherwise falls back
    to a center-ellipse silhouette fallback to guarantee zero-crash execution.
    """
    if not HAS_CV2 or not os.path.exists(video_path):
        return False

    cap = cv2.VideoCapture(video_path)
    if not cap.isOpened():
        return False

    fps = cap.get(cv2.CAP_PROP_FPS) or max_fps
    fps = min(fps, max_fps)
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))

    if end_sec is None:
        end_sec = total_frames / fps if total_frames > 0 else 5.0

    start_frame = max(0, int(start_sec * fps))
    end_frame = max(start_frame + 1, int(end_sec * fps))

    # Downscale processing for high speed (30+ FPS)
    proc_w = min(width, 540)
    proc_h = int(height * (proc_w / width))

    fourcc = cv2.VideoWriter_fourcc(*'mp4v')
    out = cv2.VideoWriter(output_mask_path, fourcc, fps, (width, height), isColor=False)

    use_mp = is_mediapipe_available()
    segmenter = None
    if use_mp:
        try:
            import mediapipe as mp
            segmenter = mp.solutions.selfie_segmentation.SelfieSegmentation(model_selection=0)
        except Exception:
            use_mp = False

    cap.set(cv2.CAP_PROP_POS_FRAMES, start_frame)
    current_frame = start_frame

    try:
        while current_frame <= end_frame:
            ret, frame = cap.read()
            if not ret or frame is None:
                break

            if use_mp and segmenter:
                small = cv2.resize(frame, (proc_w, proc_h))
                rgb = cv2.cvtColor(small, cv2.COLOR_BGR2RGB)
                res = segmenter.process(rgb)
                if res.segmentation_mask is not None:
                    # Threshold confidence and perform morphological dilation to prevent any border bleed
                    mask = (res.segmentation_mask > threshold).astype(np.uint8) * 255
                    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
                    mask = cv2.dilate(mask, kernel, iterations=1)
                    mask_full = cv2.resize(mask, (width, height), interpolation=cv2.INTER_NEAREST)
                else:
                    mask_full = np.zeros((height, width), dtype=np.uint8)
            else:
                # Heuristic person silhouette (head & shoulders oval) fallback
                mask_full = np.zeros((height, width), dtype=np.uint8)
                center_x, center_y = width // 2, int(height * 0.48)
                axes = (int(width * 0.28), int(height * 0.35))
                cv2.ellipse(mask_full, (center_x, center_y), axes, 0, 0, 360, 255, -1)

            out.write(mask_full)
            current_frame += 1

        # Pad remaining video frames with pure black mask (0) so subtitle tracks
        # after the behind segment are 100% visible and never frozen/clipped
        if current_frame < total_frames:
            black_frame = np.zeros((height, width), dtype=np.uint8)
            while current_frame < total_frames:
                out.write(black_frame)
                current_frame += 1
    finally:
        cap.release()
        out.release()
        if segmenter:
            try:
                segmenter.close()
            except Exception:
                pass

    return os.path.exists(output_mask_path) and os.path.getsize(output_mask_path) > 1000


def build_behind_subject_ass_header(width: int = 1080, height: int = 1920) -> str:
    """Header for giant depth typography."""
    return f"""[Script Info]
ScriptType: v4.00+
PlayResX: {width}
PlayResY: {height}
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: GiantBehind,Impact,140,&H0062FFF8,&H000000FF,&H00161320,&H80000000,-1,0,0,0,105,105,6,0,1,6,12,5,30,30,30,1
Style: GiantWhite,Impact,140,&H00FFFFFF,&H000000FF,&H00161320,&H80000000,-1,0,0,0,105,105,6,0,1,6,12,5,30,30,30,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""


def format_ass_time(seconds: float) -> str:
    """Convert float seconds to ASS timestamp format: H:MM:SS.cs"""
    hrs = int(seconds // 3600)
    mins = int((seconds % 3600) // 60)
    secs = int(seconds % 60)
    cs = int(round((seconds - int(seconds)) * 100))
    if cs >= 100:
        cs = 99
    return f"{hrs}:{mins:02d}:{secs:02d}.{cs:02d}"


def generate_behind_subject_ass(
    phrases: List[Dict[str, Any]],
    output_ass_path: str,
    width: int = 1080,
    height: int = 1920,
    highlight_color_hex: str = "#F8FF62"
) -> bool:
    """Generate ASS subtitle file with giant typography positioned behind subject."""
    events = []
    cy = int(height * 0.29) # Behind ears/head level, letters span wide into open background
    cx = width // 2

    for phrase in phrases:
        start_t = format_ass_time(phrase.get("start", 0.0))
        end_t = format_ass_time(phrase.get("end", 0.0))
        text = str(phrase.get("text", "")).strip().upper()
        if not text:
            continue

        # Giant punchy tracking
        style = "GiantBehind" if phrase.get("is_hero", False) else "GiantWhite"
        pos_tag = f"\\pos({cx},{cy})\\fscx108\\fscy108"
        events.append(f"Dialogue: 0,{start_t},{end_t},{style},,0,0,0,,{{{pos_tag}}}{text}")

    if not events:
        return False

    with open(output_ass_path, "w", encoding="utf-8-sig") as f:
        f.write(build_behind_subject_ass_header(width, height) + "\n".join(events) + "\n")

    return True


def composite_behind_subject_ffmpeg(
    video_path: str,
    mask_path: str,
    ass_path: str,
    output_path: str,
    spatial_ranges: Optional[List[Dict[str, Any]]] = None,
    duration: Optional[float] = None
) -> bool:
    """Composite giant text behind speaker using FFmpeg alphamerge + overlay filter,
    with dynamic negative space camera panning when side captions appear.
    """
    safe_ass_path = ass_path.replace("\\", "/").replace(":", "\\:")
    cmd_file = None
    pan_filter = ""
    split_source = "[0:v]split[pv1][pv2];"  # default: split raw video

    if spatial_ranges and duration and duration > 0:
        try:
            from pipeline.spatial_layout import build_camera_pan_commands
            cmd_text, init_crop = build_camera_pan_commands(spatial_ranges, duration)
            if cmd_text:
                # Use inline sendcmd (c= param) instead of file-based (f= param)
                # This avoids all Windows drive-letter path escaping issues in filter_complex
                # Inline format: each line "T filter opt val" becomes "T filter opt val\;"
                inline_lines = []
                for line in cmd_text.strip().splitlines():
                    line = line.strip().rstrip(";")
                    if line:
                        inline_lines.append(line + "\\;")
                inline_cmd = " ".join(inline_lines)

                _ci = dict(kv.split("=") for kv in init_crop.split(":") if "=" in kv)
                crop_init_pos = f"{_ci.get('w',1080)}:{_ci.get('h',1920)}:{_ci.get('x',0)}:{_ci.get('y',0)}"
                pan_filter = (
                    f"[0:v]sendcmd=c='{inline_cmd}',"
                    f"crop@c={crop_init_pos},"
                    f"scale=1080:1920:flags=bicubic,setsar=1[panned_v];"
                )
                split_source = "[panned_v]split[pv1][pv2];"
        except Exception as _pan_err:
            pan_filter = ""
            split_source = "[0:v]split[pv1][pv2];"

    # pv1 → ass text overlay, pv2 → alphamerge (clean fg)
    # split avoids FFmpeg "Input pad already connected" error on dual-use of same named pad
    filter_graph = (
        f"{pan_filter}"
        f"{split_source}"
        f"[1:v]format=gray,lut=y='if(gt(val,60),255,0)'[clean_mask];"
        f"[pv1]ass='{safe_ass_path}'[text_layer];"
        f"[pv2]format=yuva420p[clean_fg];"
        f"[clean_fg][clean_mask]alphamerge[speaker_fg];"
        f"[text_layer][speaker_fg]overlay=0:0:shortest=1[final_v]"
    )

    cmd = [
        "ffmpeg", "-y",
        "-i", video_path,
        "-i", mask_path,
        "-filter_complex", filter_graph,
        "-map", "[final_v]",
        "-map", "0:a?",
        "-c:v", "libx264",
        "-preset", "fast",
        "-crf", "18",
        "-c:a", "copy",
        output_path
    ]

    try:
        proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, check=False)
        return proc.returncode == 0 and os.path.exists(output_path) and os.path.getsize(output_path) > 1000
    except Exception:
        return False
    finally:
        if cmd_file and os.path.exists(cmd_file):
            try:
                os.remove(cmd_file)
            except Exception:
                pass

