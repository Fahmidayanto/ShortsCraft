"""Phase 1 Clip Processor worker for cutting and smart reframing.

Provides a self-contained, pickleable task function usable by both
ProcessPoolExecutor (multiprocessing) and ThreadPoolExecutor (threading).
"""
import os
import subprocess
from pipeline.ffmpeg_utils import video_encode_args, audio_encode_args, QUALITY_FAST


def cut_and_reframe_clip_task(task_data: dict) -> dict:
    """Execute cut and smart reframe for a single clip.
    Self-contained, pickleable, and safe for both ThreadPool and ProcessPool execution.
    """
    import main as m

    i = task_data['index']
    clip = task_data['clip']
    video_title = task_data['video_title']
    output_dir = task_data['output_dir']
    input_video = task_data['input_video']
    output_format = task_data.get('output_format', 'auto')

    start = clip['start']
    end = clip['end']
    print(f"\n🎬 Processing Clip {i+1}: {start}s - {end}s", flush=True)
    print(f"   Title: {clip.get('video_title_for_youtube_short', 'No Title')}", flush=True)

    clip_filename = f"{video_title}_clip_{i+1}.mp4"
    clip_temp_path = os.path.join(output_dir, f"temp_{clip_filename}")
    clip_final_path = os.path.join(output_dir, clip_filename)

    try:
        # Step 1: FFmpeg cut — re-encoding for precision on strict seconds
        cut_command = [
            'ffmpeg', '-y',
            '-ss', str(start),
            '-to', str(end),
            '-i', input_video,
            *video_encode_args(QUALITY_FAST),
            *audio_encode_args(),
            clip_temp_path
        ]
        subprocess.run(cut_command, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)

        # Step 2: Smart Reframing & Render Clip (9:16 Vertical Video via scene engine + MediaPipe/YOLO)
        success = m.render_clip(
            clip_temp_path, clip_final_path, output_format,
            telemetry_context={'clip_index': i, 'source_start': start})

        if success:
            print(f"   ✂️ Clip {i+1} cut: {clip_final_path}", flush=True)

        return {
            'index': i,
            'clip': clip,
            'clip_final_path': clip_final_path,
            'start': start,
            'end': end,
            'success': success,
        }
    finally:
        if os.path.exists(clip_temp_path):
            try:
                os.remove(clip_temp_path)
            except OSError:
                pass

