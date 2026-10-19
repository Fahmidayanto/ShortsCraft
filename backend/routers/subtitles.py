import os
import re
import glob
import json
import time
import asyncio
from typing import Optional, List
from fastapi import APIRouter, Request, HTTPException, Depends

from core.config import OUTPUT_DIR, BILLING_ENABLED
from core.state import jobs
from core.dependencies import (
    JobOwnerGuard,
    get_current_job_owner,
    _resolve_guard,
    require_managed_entitlement,
    reserve_managed_action,
    _strip_burned_captions,
    _archive_clip_edit_bg,
)
from schemas.subtitles import SubtitleRequest, RemoveSubtitlesRequest
import pipeline.layout_ranges as layout_ranges
import engine.recut as recut
from engine.subtitles import generate_srt, generate_ass, burn_subtitles, generate_srt_from_video

if BILLING_ENABLED:
    from cloud import config as _cloud_config, metering as _metering
else:
    _cloud_config = None
    _metering = None

router = APIRouter(tags=["Subtitles"])


def _subtitle_preview_transcript(words):
    if not words or len(words) == 0:
        raise HTTPException(status_code=400, detail="words must not be empty")
    if len(words) > 2000:
        raise HTTPException(status_code=400, detail="Too many caption words (max 2000).")
    if not any(w.text and w.text.strip() for w in words):
        raise HTTPException(status_code=400, detail="At least one word must have text")
    edited = [
        {"word": " " + w.text.strip(), "start": max(0.0, w.startMs / 1000.0),
         "end": max(0.0, w.endMs / 1000.0)}
        for w in words if w.text and w.text.strip() and w.endMs > w.startMs >= 0
    ]
    if not edited:
        raise HTTPException(status_code=400, detail="No valid words provided")
    edited.sort(key=lambda w: w["start"])
    transcript = {
        "language": "en",
        "segments": [{
            "start": edited[0]["start"],
            "end": edited[-1]["end"],
            "text": " ".join(w["word"] for w in edited),
            "words": edited,
        }],
    }
    duration = max(w["end"] for w in edited)
    return transcript, duration


@router.post("/api/subtitle/preview")
async def preview_dynamic_subtitles(
    req: SubtitleRequest,
    request: Request,
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    """Compute the same geometry used by the caption burn, without encoding."""
    await _resolve_guard(request, job_guard).require_restored_job(req.job_id)
    output_dir = os.path.join(OUTPUT_DIR, req.job_id)
    metadata = glob.glob(os.path.join(output_dir, "*_metadata.json"))
    if not metadata:
        raise HTTPException(status_code=404, detail="Metadata not found")
    with open(metadata[0], encoding="utf-8") as handle:
        clips = json.load(handle).get("shorts", [])
    if not 0 <= req.clip_index < len(clips):
        raise HTTPException(status_code=404, detail="Clip not found")
    clip = clips[req.clip_index]
    filename = os.path.basename(req.input_filename or clip.get("video_url", ""))
    path = os.path.join(output_dir, _strip_burned_captions(output_dir, filename))
    if not os.path.isfile(path):
        raise HTTPException(status_code=404, detail="Video file not found")
    transcript, duration = _subtitle_preview_transcript(req.words)
    recorded_layouts = clip.get('layout_ranges') or layout_ranges.read(path)
    from pipeline.dynamic_captions import build_dynamic_plan, video_canvas
    width, height = await asyncio.to_thread(video_canvas, path)
    req_effect = getattr(req, "effect", "dynamic")
    if req_effect == "neon_scribble":
        from pipeline.dynamic_captions import build_neon_scribble_plan
        return build_neon_scribble_plan(
            transcript, 0, duration, width=width, height=height, alignment=req.position,
            fontsize=req.font_size, font_name=req.font_name, font_color=req.font_color,
            highlight_color=req.highlight_color, border_color=req.border_color,
            border_width=req.border_width, uppercase=req.uppercase,
            bg_color=req.bg_color, bg_opacity=req.bg_opacity,
            split_ranges=layout_ranges.split_ranges(recorded_layouts),
            side_punch_ranges=layout_ranges.side_punch_zones(recorded_layouts),
            video_path=path)
    if req_effect == "slime_drip":
        from pipeline.dynamic_captions import build_slime_drip_plan
        return build_slime_drip_plan(
            transcript, 0, duration, width=width, height=height, alignment=req.position,
            fontsize=req.font_size, font_name=req.font_name, font_color=req.font_color,
            highlight_color=req.highlight_color, border_color=req.border_color,
            border_width=req.border_width, uppercase=req.uppercase,
            bg_color=req.bg_color, bg_opacity=req.bg_opacity,
            split_ranges=layout_ranges.split_ranges(recorded_layouts),
            side_punch_ranges=layout_ranges.side_punch_zones(recorded_layouts),
            video_path=path)
    if req_effect == "beveled_cutout":
        from pipeline.dynamic_captions import build_beveled_cutout_plan
        return build_beveled_cutout_plan(
            transcript, 0, duration, width=width, height=height, alignment=req.position,
            fontsize=req.font_size, font_name=req.font_name, font_color=req.font_color,
            highlight_color=req.highlight_color, border_color=req.border_color,
            border_width=req.border_width, uppercase=req.uppercase,
            bg_color=req.bg_color, bg_opacity=req.bg_opacity,
            split_ranges=layout_ranges.split_ranges(recorded_layouts),
            side_punch_ranges=layout_ranges.side_punch_zones(recorded_layouts),
            video_path=path)
    if req_effect == "cinematic_split":
        from pipeline.dynamic_captions import build_cinematic_plan
        return build_cinematic_plan(
            transcript, 0, duration, width=width, height=height, alignment=req.position,
            fontsize=req.font_size, font_name=req.font_name, font_color=req.font_color,
            highlight_color=req.highlight_color, border_color=req.border_color,
            border_width=req.border_width, uppercase=req.uppercase,
            bg_color=req.bg_color, bg_opacity=req.bg_opacity,
            split_ranges=layout_ranges.split_ranges(recorded_layouts),
            side_punch_ranges=layout_ranges.side_punch_zones(recorded_layouts),
            video_path=path)
    return build_dynamic_plan(
        transcript, 0, duration, width=width, height=height, alignment=req.position,
        fontsize=req.font_size, font_name=req.font_name, font_color=req.font_color,
        highlight_color=req.highlight_color, border_color=req.border_color,
        border_width=req.border_width, uppercase=req.uppercase,
        bg_color=req.bg_color, bg_opacity=req.bg_opacity,
        split_ranges=layout_ranges.split_ranges(recorded_layouts),
        side_punch_ranges=layout_ranges.side_punch_zones(recorded_layouts),
        style_mode=("multi_style" if req_effect == "multi_style" else "dynamic"),
        video_path=path)


@router.post("/api/subtitle")
async def add_subtitles(
    req: SubtitleRequest,
    request: Request,
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    await require_managed_entitlement(request)
    job = await _resolve_guard(request, job_guard).require_restored_job(req.job_id)

    # We need to access metadata.json to get the transcript
    output_dir = os.path.join(OUTPUT_DIR, req.job_id)
    json_files = glob.glob(os.path.join(output_dir, "*_metadata.json"))
    
    if not json_files:
        raise HTTPException(status_code=404, detail="Metadata not found")
        
    with open(json_files[0], 'r') as f:
        data = json.load(f)
        
    transcript = data.get('transcript')
    if not transcript:
        raise HTTPException(status_code=400, detail="Transcript not found in metadata. Please process a new video.")
        
    clips = data.get('shorts', [])
    if not 0 <= req.clip_index < len(clips):
        raise HTTPException(status_code=404, detail="Clip not found")
        
    clip_data = clips[req.clip_index]

    # Recut clips concatenate several source segments, so their caption window
    # is not the flat start..end range — restyle against the clip-relative
    # remapped transcript instead.
    recipe_segments = (clip_data.get('recipe') or {}).get('segments')
    if recipe_segments:
        sub_transcript = recut.virtual_transcript(transcript, recipe_segments)
        sub_start, sub_end = 0.0, recut.total_duration(recipe_segments)
    else:
        sub_transcript = transcript
        sub_start = clip_data.get('start', 0)
        sub_end = clip_data.get('end', 0)

    # User-edited captions win over both: build a synthetic clip-relative
    # transcript from them so the SRT/ASS generators burn the edited words
    # verbatim (issue #69 — edits used to be dropped on this path).
    if req.words:
        if len(req.words) > 2000:
            raise HTTPException(status_code=400, detail="Too many caption words (max 2000).")
        # Leading space = Whisper's word-boundary convention; without it the
        # block collector treats each word as a continuation fragment and
        # glues the whole line together.
        edited = [
            {"word": " " + w.text.strip(), "start": max(0.0, w.startMs / 1000.0),
             "end": max(0.0, w.endMs / 1000.0)}
            for w in req.words if w.text.strip() and w.endMs > w.startMs >= 0
        ]
        if edited:
            edited.sort(key=lambda w: w["start"])
            sub_transcript = {
                "language": (transcript or {}).get("language", "en"),
                "segments": [{
                    "start": edited[0]["start"], "end": edited[-1]["end"],
                    "text": " ".join(w["word"] for w in edited),
                    "words": edited,
                }],
            }
            sub_start, sub_end = 0.0, max(w["end"] for w in edited)

    # Video Path
    if req.input_filename:
        # Use chained file
        filename = os.path.basename(req.input_filename)
    else:
        # Fallback to standard naming
        filename = clip_data.get('video_url', '').split('/')[-1]
        if not filename:
             base_name = os.path.basename(json_files[0]).replace('_metadata.json', '')
             filename = f"{base_name}_clip_{req.clip_index+1}.mp4"

    # Re-subtitling must replace previous subtitles instead of burning over them.
    filename = _strip_burned_captions(output_dir, filename)

    input_path = os.path.join(output_dir, filename)
    if not os.path.exists(input_path):
        raise HTTPException(status_code=404, detail=f"Video file not found: {input_path}")

    # Define outputs
    generation_id = int(time.time())
    is_karaoke = req.style == "karaoke"
    srt_filename = f"subs_{req.clip_index}_{generation_id}.{'ass' if is_karaoke else 'srt'}"
    srt_path = os.path.join(output_dir, srt_filename)

    # Style options shared by the karaoke ASS generator paths.
    recorded_layouts = clip_data.get('layout_ranges') or layout_ranges.read(input_path)
    seam_ranges = layout_ranges.split_ranges(recorded_layouts)
    karaoke_opts = dict(
        split_ranges=seam_ranges,
        side_punch_ranges=layout_ranges.side_punch_zones(recorded_layouts),
        alignment=req.position, fontsize=req.font_size, font_name=req.font_name,
        font_color=req.font_color, border_color=req.border_color,
        border_width=req.border_width, highlight_color=req.highlight_color,
        bg_color=req.bg_color, bg_opacity=req.bg_opacity,
        effect=req.effect, base_opacity=req.base_opacity, uppercase=req.uppercase,
    )
    if is_karaoke and req.effect in ("dynamic", "multi_style", "beveled_cutout", "slime_drip", "neon_scribble"):
        from pipeline.dynamic_captions import video_canvas
        width, height = await asyncio.to_thread(video_canvas, input_path)
        karaoke_opts.update(canvas_width=width, canvas_height=height)

    # Output video
    output_filename = f"subtitled_{generation_id}_{filename}"
    output_path = os.path.join(output_dir, output_filename)

    is_dubbed = filename.startswith("translated_")
    subtitle_minutes = (_cloud_config.subtitle_minutes_for(filename)
                        if BILLING_ENABLED and _cloud_config else 0)
    reservation_id = await reserve_managed_action(
        request, subtitle_minutes, req.job_id, "subtitle")

    try:
        if is_dubbed:
            print("🎙️ Dubbed video detected, transcribing audio for subtitles...")
            def run_transcribe_srt():
                if is_karaoke:
                    return generate_srt_from_video(input_path, srt_path, style="karaoke", **karaoke_opts)
                return generate_srt_from_video(input_path, srt_path)

            loop = asyncio.get_event_loop()
            success = await loop.run_in_executor(None, run_transcribe_srt)
        elif is_karaoke:
            remotion_out = output_path if req.effect in ("multi_style", "cinematic_split", "beveled_cutout", "slime_drip", "neon_scribble") else None
            clip_hook = clip_data.get('auto_hook') or clip_data.get('hook')
            is_already_hooked = filename.startswith("hooked_")
            hook_to_pass = None if is_already_hooked else clip_hook
            success = generate_ass(sub_transcript, sub_start, sub_end, srt_path,
                                   video_path=input_path, video_output_path=remotion_out,
                                   hook_config=hook_to_pass,
                                   **karaoke_opts)
        else:
            success = generate_srt(sub_transcript, sub_start, sub_end, srt_path)

        if not success:
             raise HTTPException(status_code=400, detail="No words found for this clip range.")

        # Burn Subtitles (skipped when Remotion rendered directly)
        if success == "remotion":
            pass
        else:
            def run_burn():
                 burn_subtitles(input_path, srt_path, output_path,
                               alignment=req.position, fontsize=req.font_size,
                               font_name=req.font_name, font_color=req.font_color,
                               border_color=req.border_color, border_width=req.border_width,
                               bg_color=req.bg_color, bg_opacity=req.bg_opacity)

            loop = asyncio.get_event_loop()
            await loop.run_in_executor(None, run_burn)

    except Exception as e:
        print(f"❌ Subtitle Error: {e}")
        if reservation_id and _metering:
            await _metering.release_reservation(reservation_id)
        raise HTTPException(status_code=500, detail=str(e))

    if reservation_id and _metering:
        await _metering.commit_reservation(reservation_id)

    # Update InMemory Jobs
    if req.clip_index < len(job.get('result', {}).get('clips', [])):
         job['result']['clips'][req.clip_index]['video_url'] = f"/videos/{req.job_id}/{output_filename}"
    
    # Update Metadata on Disk (Persistence)
    try:
        if req.clip_index < len(clips):
            clips[req.clip_index]['video_url'] = f"/videos/{req.job_id}/{output_filename}"
            data['shorts'] = clips
            with open(json_files[0], 'w') as f:
                json.dump(data, f, indent=4)
                print(f"✅ Metadata updated with subtitled video for clip {req.clip_index}")
    except Exception as e:
        print(f"⚠️ Failed to update metadata.json: {e}")

    _archive_clip_edit_bg(req.job_id, req.clip_index, output_filename)

    return {
        "success": True,
        "new_video_url": f"/videos/{req.job_id}/{output_filename}"
    }


@router.post("/api/subtitle/remove")
async def remove_subtitles(
    req: RemoveSubtitlesRequest,
    request: Request,
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    """Point a clip back at its un-captioned original."""
    await require_managed_entitlement(request)
    job = await _resolve_guard(request, job_guard).require_restored_job(req.job_id)

    output_dir = os.path.join(OUTPUT_DIR, req.job_id)
    json_files = glob.glob(os.path.join(output_dir, "*_metadata.json"))
    if not json_files:
        raise HTTPException(status_code=404, detail="Metadata not found")
    with open(json_files[0], 'r') as f:
        data = json.load(f)
    clips = data.get('shorts', [])
    if req.clip_index >= len(clips):
        raise HTTPException(status_code=404, detail="Clip not found")

    filename = os.path.basename(
        req.input_filename
        or (clips[req.clip_index].get('video_url') or '').split('/')[-1]
        or f"{os.path.basename(json_files[0]).replace('_metadata.json', '')}"
           f"_clip_{req.clip_index + 1}.mp4")

    # Walk back subtitled_ prefixes
    while True:
        m = re.match(r'^subtitled_\d+_(.+)$', filename)
        if not m or not os.path.exists(os.path.join(output_dir, m.group(1))):
            break
        filename = m.group(1)

    if not os.path.exists(os.path.join(output_dir, filename)):
        raise HTTPException(status_code=404,
                            detail="The original clip is no longer available.")

    new_url = f"/videos/{req.job_id}/{filename}"
    if req.clip_index < len(job.get('result', {}).get('clips', [])):
        job['result']['clips'][req.clip_index]['video_url'] = new_url
    try:
        clips[req.clip_index]['video_url'] = new_url
        data['shorts'] = clips
        with open(json_files[0], 'w') as f:
            json.dump(data, f, indent=4)
    except Exception as e:
        print(f"⚠️ Failed to update metadata.json: {e}")

    _archive_clip_edit_bg(req.job_id, req.clip_index, filename)
    return {"success": True, "new_video_url": new_url}

