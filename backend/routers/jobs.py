import os
import re
import sys
import uuid
import subprocess
import threading
import json
import shutil
import glob
import hashlib
import hmac
import time
import zipfile
import math
import functools
import asyncio
import signal
import socket
from urllib.parse import quote as _url_quote, unquote as _url_unquote
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, Optional, List

import httpx
from fastapi import APIRouter, UploadFile, File, Form, HTTPException, Request, Header, BackgroundTasks, Depends
from fastapi.responses import FileResponse, JSONResponse
from starlette.background import BackgroundTask
from pydantic import BaseModel

import services.llm_backend as llm_backend
import engine.recut as recut
from services.s3_uploader import upload_job_artifacts

from core.config import (
    UPLOAD_DIR,
    OUTPUT_DIR,
    MAX_CONCURRENT_JOBS,
    MAX_FILE_SIZE_MB,
    OUTPUT_MAX_GB,
    UPLOADS_MAX_GB,
    QUALITY_GATE_MIN_HEIGHT,
    MIN_SOURCE_SECONDS,
    QUALITY_PROBE_SCRIPT,
    DISABLE_YOUTUBE_URL,
    BILLING_ENABLED,
    AUTH_ENABLED,
    JOB_RETENTION_SECONDS,
    SOURCE_RETENTION_SECONDS,
    DEBUG_LOGS,
)
from core.security import is_masked_key
from core.dependencies import (
    get_current_user_optional,
    _user_from_request,
    _owner_id,
    _assert_job_owner,
    JobOwnerGuard,
    get_current_job_owner,
    get_owned_restored_job,
    get_owned_thumbnail_session,
    _resolve_guard,
    resolve_gemini,
    gemini_missing_error,
)
from core.state import (
    job_queue,
    _job_seq,
    jobs,
    thumbnail_sessions,
    publish_jobs,
    concurrency_semaphore,
    enqueue_job as _enqueue_job,
)
from routers.projects import (
    _get_or_create_thumbnail,
    _get_or_create_landscape_cover,
    get_history,
    get_projects,
    restore_project,
)

if BILLING_ENABLED:
    import cloud
    from cloud import managed_keys, metering as _metering, config as _cloud_config, alerts as _alerts
else:
    cloud = None
    managed_keys = None
    _metering = None
    _cloud_config = None
    _alerts = None

if AUTH_ENABLED and not BILLING_ENABLED:
    import cloud

THUMBNAILS_DIR = os.path.join(OUTPUT_DIR, "thumbnails")


def _clip_video_url(job_id: str, filename: str) -> str:
    """Build a percent-encoded /videos/ URL so filenames with '#', '%', '?' or spaces never break playback."""
    return f"/videos/{_url_quote(str(job_id), safe='')}/{_url_quote(str(filename or ''), safe='')}"

router = APIRouter(tags=["Jobs & Queue"])

# Probe rate limiter. In-memory, resets on restart by design — the hard monthly
# quota lives in the metering ledger; this only stops someone hammering the
# proxy with metadata probes.
_probe_times: dict = {}  # user_id -> [monotonic timestamps]
PROBES_PER_HOUR = 15

# Out-of-minutes upsell email: at most one per user per day (a client may
# retry the same 402 many times).
_last_quota_email: dict = {}
_QUOTA_EMAIL_COOLDOWN = 24 * 3600


def _maybe_send_quota_email(user):
    if user is None or user.plan != "free" or not user.email:
        return
    now = time.monotonic()
    last = _last_quota_email.get(str(user.id))
    if last is not None and now - last < _QUOTA_EMAIL_COOLDOWN:
        return
    _last_quota_email[str(user.id)] = now
    from cloud.emails import send_out_of_minutes_email
    upgrade_url = f"{_cloud_config.settings.frontend_url}/#/pricing"
    asyncio.create_task(send_out_of_minutes_email(user.email, upgrade_url))


def _check_probe_rate(user_id):
    now = time.monotonic()
    times = _probe_times.setdefault(str(user_id), [])
    times[:] = [t for t in times if now - t < 3600]
    if len(times) >= PROBES_PER_HOUR:
        raise HTTPException(status_code=429,
                            detail="Too many requests this hour. Please slow down.")
    times.append(now)


async def reserve_process_minutes(request, url, input_path, job_id):
    """Meter a managed /api/process request.

    Returns (user_id, priority, reservation_id, plan).

    BYOK / self-host requests don't consume minutes (priority 2, no reservation).
    For a managed (entitled, no BYOK header) request this probes the input
    duration, enforces the per-user concurrent-job limit, and reserves minutes —
    raising 402 (quota) or 429 (too many jobs) as needed.

    NOTE: in cloud mode ``resolve_gemini`` ignores ``X-Gemini-Key`` (paid-only,
    no BYOK), so we must NOT skip metering just because that header is present —
    otherwise a client could send a dummy header and run unlimited managed jobs
    on the operator's key for free. Only skip metering when billing is off.
    """
    if not BILLING_ENABLED:
        return None, 2, None, None
    user = await _user_from_request(request)
    if not managed_keys.has_active_entitlement(user):
        return None, 2, None, None  # shouldn't happen (resolve_gemini would have 402'd)

    priority = _cloud_config.PLAN_PRIORITY.get(user.plan, 1)

    # Per-user simultaneous job cap.
    limit = _cloud_config.PLAN_JOB_LIMIT.get(user.plan, 2)
    active = sum(1 for j in jobs.values()
                 if j.get('user_id') == user.id and j.get('status') in ('queued', 'processing'))
    if active >= limit:
        raise HTTPException(status_code=429,
                            detail="You already have the maximum number of jobs running. Please wait.")

    # Out of minutes -> 402 before probing. The probe is a real yt-dlp metadata
    # fetch through the download proxies, and every job costs at least one
    # minute, so a user at zero can be turned away without spending bandwidth on
    # a duration we are about to reject anyway (4 of 12 submissions in the
    # 21-aug-2026 sample were quota 402s that had already paid for their probe).
    balance = await _metering.get_balance(user.id)
    if balance["remaining"] < 1:
        _maybe_send_quota_email(user)
        raise HTTPException(status_code=402, detail={
            "error": "quota_exceeded",
            "minutes_required": 1,
            "minutes_remaining": balance["remaining"],
        })

    # Probe rate limit: probing costs a (cheap) proxied metadata call. The
    # 20-minute monthly quota is the real bound on free usage; there is no daily
    # job cap.
    _check_probe_rate(user.id)

    # Probe input duration (blocking → run in a thread). When today's paid
    # traffic is over budget, the probe (and below, the job itself) runs
    # without the per-GB proxy: statics or nothing.
    paid_allowed = True
    try:
        from cloud import proxy_ledger as _pl
        paid_allowed = not await _pl.budget_exceeded()
    except Exception:
        pass
    loop = asyncio.get_event_loop()
    try:
        if url:
            minutes = await loop.run_in_executor(
                None, functools.partial(_metering.probe_url_minutes, url,
                                        allow_paid=paid_allowed))
        else:
            minutes = await loop.run_in_executor(None, _metering.probe_file_minutes, input_path)
    except Exception:
        raise HTTPException(status_code=400,
                            detail="Could not determine the video duration. Try a different source.")
    finally:
        # A probe that had to reach the paid proxy leaves an event behind;
        # record it (DB row + Telegram) whether or not the probe succeeded.
        try:
            from cloud import proxy_ledger as _pl
            await _pl.drain_probe_events()
        except Exception:
            pass
    minutes = max(1, math.ceil(minutes))

    try:
        reservation_id = await _metering.reserve_minutes(user.id, minutes, job_id)
    except _metering.QuotaExceeded as e:
        _maybe_send_quota_email(user)
        raise HTTPException(status_code=402, detail={
            "error": "quota_exceeded",
            "minutes_required": e.required,
            "minutes_remaining": e.remaining,
        })

    return user.id, priority, reservation_id, user.plan


async def reserve_managed_action(request, minutes, job_id, job_type):
    """Reserve quota for a synchronous managed action (e.g. thumbnail image gen).

    Returns a reservation_id to commit/release around the work, or None for
    BYOK / self-host. Raises 402 when the user is out of minutes.
    """
    if not BILLING_ENABLED:
        return None
    if minutes <= 0:
        # Free action (e.g. burning captions). Skip the ledger entirely rather
        # than writing a 0-minute row on every call — the endpoint's own
        # entitlement gate is what bounds it.
        return None
    user = await _user_from_request(request)
    if not managed_keys.has_active_entitlement(user):
        return None  # BYOK header path (self-host) — not metered
    try:
        return await _metering.reserve_minutes(user.id, minutes, job_id, job_type)
    except _metering.QuotaExceeded as e:
        _maybe_send_quota_email(user)
        raise HTTPException(status_code=402, detail={
            "error": "quota_exceeded",
            "minutes_required": e.required,
            "minutes_remaining": e.remaining,
        })


async def require_managed_entitlement(request):
    """Gate a managed compute endpoint that doesn't resolve a Gemini key itself.

    Some endpoints (subtitle/hook FFmpeg re-encodes, render proxy, the thumbnail
    upload that kicks off a YouTube download + Whisper) do expensive server work
    without ever calling ``resolve_gemini``, so nothing was stopping an anonymous
    or non-entitled caller from driving unbounded compute in cloud mode. In cloud
    mode this rejects them with 402; it's a no-op for self-host (BILLING off).
    """
    if not BILLING_ENABLED:
        return None
    user = await _user_from_request(request)
    if not managed_keys.has_active_entitlement(user):
        raise gemini_missing_error()
    return user


def _relocate_root_job_artifacts(job_id: str, job_output_dir: str) -> bool:
    """
    Backward-compat rescue:
    If main.py accidentally wrote metadata/clips into OUTPUT_DIR root (e.g. output/<jobid>_...),
    move them into output/<job_id>/ so the API can find and serve them.
    """
    try:
        os.makedirs(job_output_dir, exist_ok=True)
        root = OUTPUT_DIR
        pattern = os.path.join(root, f"{job_id}_*_metadata.json")
        meta_candidates = sorted(glob.glob(pattern), key=lambda p: os.path.getmtime(p), reverse=True)
        if not meta_candidates:
            return False

        # Move the newest metadata and its associated clips.
        metadata_path = meta_candidates[0]
        base_name = os.path.basename(metadata_path).replace("_metadata.json", "")

        # Move metadata
        dest_metadata = os.path.join(job_output_dir, os.path.basename(metadata_path))
        if os.path.abspath(metadata_path) != os.path.abspath(dest_metadata):
            shutil.move(metadata_path, dest_metadata)

        # Move any clips that match the same base_name into the job folder
        clip_pattern = os.path.join(root, f"{base_name}_clip_*.mp4")
        for clip_path in glob.glob(clip_pattern):
            dest_clip = os.path.join(job_output_dir, os.path.basename(clip_path))
            if os.path.abspath(clip_path) != os.path.abspath(dest_clip):
                shutil.move(clip_path, dest_clip)

        # Also move any temp_ clips that might remain
        temp_clip_pattern = os.path.join(root, f"temp_{base_name}_clip_*.mp4")
        for clip_path in glob.glob(temp_clip_pattern):
            dest_clip = os.path.join(job_output_dir, os.path.basename(clip_path))
            if os.path.abspath(clip_path) != os.path.abspath(dest_clip):
                shutil.move(clip_path, dest_clip)

        return True
    except Exception:
        return False


def _canonical_clip_file(output_dir, base_name, index):
    """The file to serve for clip ``index``, preferring a derived version.

    The pipeline writes the clean reframe as ``<base>_clip_<n>.mp4`` and any
    post-processing (auto-captions, /api/subtitle re-styles, and clip-editor
    recuts) as ``subtitled_<ts>_<clean>.mp4`` / ``recut_<ts>_<clean>.mp4``,
    keeping the original for re-styling. Every place that rebuilds the
    canonical name from disk — restore after a restart, the R2 upload, the
    download bundle — must therefore resolve to the newest derived file, or
    clips silently lose their captions (or their recut) on a redeploy.
    """
    clean = f"{base_name}_clip_{index + 1}.mp4"
    try:
        derived = (glob.glob(os.path.join(output_dir, f"subtitled_*_{clean}"))
                   + glob.glob(os.path.join(output_dir, f"recut_*_{clean}"))
                   + glob.glob(os.path.join(output_dir, f"hooked_*_{clean}"))
                   + glob.glob(os.path.join(output_dir, f"hook_{clean}")))
    except Exception:
        derived = []
    if not derived:
        if os.path.exists(os.path.join(output_dir, clean)):
            return clean
        # Fallback when base_name came from a secondary metadata file (e.g. source_metadata.json)
        any_derived = (
            glob.glob(os.path.join(output_dir, f"subtitled_*_clip_{index + 1}.mp4"))
            + glob.glob(os.path.join(output_dir, f"recut_*_clip_{index + 1}.mp4"))
            + glob.glob(os.path.join(output_dir, f"hooked_*_clip_{index + 1}.mp4"))
            + glob.glob(os.path.join(output_dir, f"hook_*_clip_{index + 1}.mp4"))
        )
        if any_derived:
            return os.path.basename(max(any_derived, key=os.path.getmtime))
        any_clean = [
            p for p in glob.glob(os.path.join(output_dir, f"*_clip_{index + 1}.mp4"))
            if not os.path.basename(p).startswith(("temp_", "raw_clip_"))
        ]
        if any_clean:
            return os.path.basename(max(any_clean, key=os.path.getmtime))
        temps = glob.glob(os.path.join(output_dir, f"temp_*_clip_{index + 1}.mp4"))
        if temps and os.path.exists(temps[0]):
            return os.path.basename(temps[0])
        return clean
    # Highest timestamp wins — that's the most recent styling.
    return os.path.basename(max(derived, key=os.path.getmtime))


def _strip_burned_captions(output_dir, filename):
    """Walk ``subtitled_<ts>_`` prefixes back to the file without burned captions.

    Returns the name unchanged when there is nothing to strip (or when the
    underlying file is gone, e.g. a library restore that only kept the current
    version).
    """
    while True:
        m = re.match(r'^subtitled_\d+_(.+)$', filename)
        if not m or not os.path.exists(os.path.join(output_dir, m.group(1))):
            return filename
        filename = m.group(1)


def _strip_burned_hook(output_dir, filename):
    """Walk ``hooked_<ts>_`` (and legacy ``hook_``) prefixes back to the file
    without a burned hook. Same fail-safe contract as _strip_burned_captions:
    the name is returned unchanged when there is nothing to strip or the
    underlying file is gone."""
    while True:
        m = re.match(r'^(?:hooked_\d+_|hook_)(.+)$', filename)
        if not m or not os.path.exists(os.path.join(output_dir, m.group(1))):
            return filename
        filename = m.group(1)


def _reapply_captions(job_id, clip_index, video_path):
    """Re-burn the default captions onto a freshly derived file.

    Captions must always be the LAST layer. Editing or hooking a clip that
    already had them burned in produced `edited_subtitled_<...>`, and the next
    subtitle pass then stacked a second caption layer on top of the first —
    visibly doubled and unreadable in real user clips (26-jul-2026). So the
    derivation runs on the clean file and captions go back on afterwards.

    Returns the captioned path, or None if there was nothing to caption.
    """
    try:
        meta_files = glob.glob(os.path.join(OUTPUT_DIR, job_id, "*_metadata.json"))
        if not meta_files:
            return None
        with open(meta_files[0], 'r') as f:
            data = json.load(f)
        transcript = data.get('transcript')
        clips = data.get('shorts', [])
        if not transcript or clip_index >= len(clips):
            return None
        clip = clips[clip_index]
        import main as _main
        # A recut clip is a concatenation of source segments, so the flat
        # start..end window is wrong for it — caption against the clip-relative
        # remapped transcript instead (same trick /api/subtitle uses).
        recipe_segments = (clip.get('recipe') or {}).get('segments')
        if recipe_segments:
            v_transcript = recut.virtual_transcript(transcript, recipe_segments)
            return _main.auto_caption_clip(
                video_path, v_transcript, 0.0,
                recut.total_duration(recipe_segments))
        return _main.auto_caption_clip(video_path, transcript,
                                       clip['start'], clip['end'])
    except Exception as e:
        print(f"⚠️  Could not re-apply captions to {video_path}: {e}")
        return None


def _get_project_timestamp(job_dir: str) -> str:
    """Retrieve reliable creation timestamp of a project based on its metadata or earliest clip."""
    if not job_dir or not os.path.isdir(job_dir):
        return datetime.now(timezone.utc).isoformat()
    meta_files = glob.glob(os.path.join(job_dir, "*_metadata.json"))
    if meta_files and os.path.isfile(meta_files[0]):
        mtime = os.path.getmtime(meta_files[0])
        return datetime.fromtimestamp(mtime, timezone.utc).isoformat()
    clip_files = glob.glob(os.path.join(job_dir, "*_clip_1.mp4"))
    if clip_files and os.path.isfile(clip_files[0]):
        mtime = os.path.getmtime(clip_files[0])
        return datetime.fromtimestamp(mtime, timezone.utc).isoformat()
    try:
        stat = os.stat(job_dir)
        ctime = min(stat.st_ctime, stat.st_mtime)
        return datetime.fromtimestamp(ctime, timezone.utc).isoformat()
    except Exception:
        return datetime.now(timezone.utc).isoformat()


def _pick_metadata_json(job_dir: str):
    """Select the richest *_metadata.json in job_dir (preferring non-empty shorts, newest first).

    Falls back to agent_clips_override.json / clips_plan.json when a secondary metadata file
    (such as source_metadata.json) exists with empty shorts.
    """
    if not job_dir or not os.path.isdir(job_dir):
        return None, {}
    meta_files = sorted(
        glob.glob(os.path.join(job_dir, "*_metadata.json")),
        key=lambda p: os.path.getmtime(p) if os.path.exists(p) else 0,
        reverse=True,
    )
    best_path = None
    best_data: Dict[str, Any] = {}
    for mf in meta_files:
        try:
            if os.path.getsize(mf) == 0:
                continue
            with open(mf, 'r', encoding='utf-8') as f:
                data = json.load(f)
            if not isinstance(data, dict):
                continue
            shorts = data.get('shorts')
            if isinstance(shorts, list) and len(shorts) > 0:
                return mf, data
            if best_path is None:
                best_path, best_data = mf, data
        except Exception:
            continue

    if best_path is not None and not best_data.get('shorts'):
        for fallback_name in ("agent_clips_override.json", "clips_plan.json"):
            fb_path = os.path.join(job_dir, fallback_name)
            if not os.path.isfile(fb_path) or os.path.getsize(fb_path) == 0:
                continue
            try:
                with open(fb_path, 'r', encoding='utf-8') as f:
                    fb = json.load(f)
                fb_shorts = fb.get('shorts') if isinstance(fb, dict) else (fb if isinstance(fb, list) else None)
                if isinstance(fb_shorts, list) and len(fb_shorts) > 0:
                    merged = dict(best_data)
                    merged['shorts'] = fb_shorts
                    return best_path, merged
            except Exception:
                continue
    return best_path, best_data


def _recover_jobs_from_disk():
    """Rebuild completed jobs from OUTPUT_DIR after a restart (issue #46 / #18).

    Jobs live in memory, so a restart used to orphan finished clips that are
    still on disk: the frontend restores the job_id from localStorage but every
    endpoint answers 404 "Job not found". Rebuild a minimal completed record
    for each job directory that has a metadata JSON.
    """
    recovered = 0
    try:
        entries = os.listdir(OUTPUT_DIR)
    except FileNotFoundError:
        return
    for job_id in entries:
        job_path = os.path.join(OUTPUT_DIR, job_id)
        if not os.path.isdir(job_path) or job_id in jobs:
            continue
        target_json, data = _pick_metadata_json(job_path)
        if not target_json:
            continue
        try:
            base_name = os.path.basename(target_json).replace('_metadata.json', '')
            clips = data.get('shorts', [])
            for i, clip in enumerate(clips):
                clip_filename = _canonical_clip_file(job_path, base_name, i)
                if not clip.get('video_url'):
                    clip['video_url'] = _clip_video_url(job_id, clip_filename)
                thumb_path = os.path.join(job_path, f"thumb_clip_{i + 1}.jpg")
                if not os.path.isfile(thumb_path) or os.path.getsize(thumb_path) == 0:
                    mp4_full = os.path.join(job_path, clip_filename) if clip_filename else None
                    thumb = _get_or_create_thumbnail(job_path, job_id, i, mp4_full)
                    clip['thumbnail_url'] = thumb or f"/videos/{job_id}/thumb_clip_{i + 1}.jpg"
                elif not clip.get('thumbnail_url'):
                    clip['thumbnail_url'] = f"/videos/{job_id}/thumb_clip_{i + 1}.jpg"
                if clip.get('end') is not None and clip.get('start') is not None:
                    clip['duration'] = round(float(clip['end']) - float(clip['start']), 2)
            owner = None
            owner_path = os.path.join(job_path, ".owner")
            if os.path.exists(owner_path):
                with open(owner_path) as f:
                    raw = f.read().strip()
                owner = int(raw) if raw.isdigit() else (raw or None)
            jobs[job_id] = {
                'status': 'completed',
                'logs': ["♻️ Job recovered from disk after server restart."],
                'output_dir': job_path,
                'user_id': owner,
                'created_at': _get_project_timestamp(job_path),
                'result': {'clips': clips, 'cost_analysis': data.get('cost_analysis')},
            }
            recovered += 1
        except Exception as e:
            print(f"⚠️ Could not recover job {job_id}: {e}")
    if recovered:
        print(f"♻️  Recovered {recovered} completed job(s) from disk.")


# --- Mid-flight job resume (survive a redeploy without losing work) ----------
_RESUME_FILE = ".resume.json"
MAX_RESUME_ATTEMPTS = 2

# --- Deploy handover (two instances, one disk) -------------------------------
INSTANCE_ID = os.environ.get("INSTANCE_ID") or socket.gethostname()
_INSTANCE_MARKER = ".instance"
HEARTBEAT_EVERY = 10                 # seconds between manifest heartbeats
HEARTBEAT_STALE_AFTER = 60           # no heartbeat for this long = nobody has it
RESUME_SCAN_INTERVAL = 30            # seconds between looks for stale manifests
HANDOVER_CHECK_INTERVAL = 5          # seconds between looks at the marker
DRAIN_TIMEOUT_SECONDS = int(os.environ.get("DRAIN_TIMEOUT_SECONDS", "840"))
PROXY_DRAIN_SECONDS = float(os.environ.get("PROXY_DRAIN_SECONDS", "20"))
HARD_EXIT_SECONDS = float(os.environ.get("HARD_EXIT_SECONDS", "30"))
_draining = False
_stopping = False                    # SIGTERM received: report not-ready so the
                                     # proxy stops routing here before the
                                     # listening socket closes
_running_jobs: set = set()           # job ids with a live subprocess here


def _manifest_path(job_id):
    return os.path.join(OUTPUT_DIR, job_id, _RESUME_FILE)


def _read_manifest(job_id):
    try:
        with open(_manifest_path(job_id)) as f:
            return json.load(f)
    except FileNotFoundError:
        return None
    except Exception as e:
        print(f"⚠️ Bad resume manifest for {job_id}: {e}")
        return None


def _touch_manifest(job_id, now=None):
    """Stamp 'this instance is running it, as of now' into the manifest."""
    m = _read_manifest(job_id)
    if m is None:
        return
    m["heartbeat"] = now if now is not None else time.time()
    m["instance"] = INSTANCE_ID
    try:
        with open(_manifest_path(job_id), "w") as f:
            json.dump(m, f)
    except Exception as e:
        print(f"⚠️ Could not heartbeat manifest for {job_id}: {e}")


def _manifest_busy_elsewhere(m, now=None):
    """True when ANOTHER instance heartbeated this job recently. Our own id
    with a fresh heartbeat is a job WE were running before a restart of this
    same container (same hostname) — that one must be resumed, not skipped."""
    now = time.time() if now is None else now
    return (m.get("instance") not in (None, INSTANCE_ID)
            and now - float(m.get("heartbeat") or 0) < HEARTBEAT_STALE_AFTER)


def _write_instance_marker():
    try:
        os.makedirs(OUTPUT_DIR, exist_ok=True)
        with open(os.path.join(OUTPUT_DIR, _INSTANCE_MARKER), "w") as f:
            f.write(INSTANCE_ID)
    except Exception as e:
        print(f"⚠️ Could not write instance marker: {e}")


def _read_instance_marker():
    try:
        with open(os.path.join(OUTPUT_DIR, _INSTANCE_MARKER)) as f:
            return f.read().strip()
    except Exception:
        return None


def _begin_drain(reason):
    global _draining
    if not _draining:
        _draining = True
        print(f"⏸️ Draining ({reason}): finishing {len(_running_jobs)} running job(s), "
              f"starting none.")


def _check_instance_marker():
    """A different id in the marker means a newer instance is up: drain."""
    other = _read_instance_marker()
    if other and other != INSTANCE_ID:
        _begin_drain(f"newer instance {other} is up")
        return True
    return False


async def _handover_watch():
    while not _draining:
        await asyncio.sleep(HANDOVER_CHECK_INTERVAL)
        _check_instance_marker()


async def _resume_scan():
    """Keep looking for manifests nobody is running (the old instance left
    them queued, or was killed at the end of its grace period)."""
    while True:
        await asyncio.sleep(RESUME_SCAN_INTERVAL)
        if _draining:
            continue
        try:
            _resume_interrupted_jobs()
        except Exception as e:
            print(f"⚠️ Resume scan failed: {e}")


async def _drain_then_exit(previous_handler=None, timeout=None, proxy_grace=None,
                           hard_exit_after=None):
    """Wait for running jobs (bounded), let the proxy notice we are not ready,
    then hand the signal to uvicorn."""
    timeout = DRAIN_TIMEOUT_SECONDS if timeout is None else timeout
    proxy_grace = PROXY_DRAIN_SECONDS if proxy_grace is None else proxy_grace
    hard_exit_after = HARD_EXIT_SECONDS if hard_exit_after is None else hard_exit_after
    deadline = time.time() + timeout
    while _running_jobs and time.time() < deadline:
        await asyncio.sleep(1)
    if _running_jobs:
        print(f"⏱️ Drain timeout after {timeout}s with {len(_running_jobs)} job(s) still "
              f"running — they will resume on the next instance.")
    else:
        print("✅ Drained: no running jobs.")
    if proxy_grace > 0:
        print(f"⏳ Serving {proxy_grace:.0f}s more while the proxy drops this instance.")
        await asyncio.sleep(proxy_grace)
    print("👋 Shutting down.")
    if hard_exit_after > 0:
        threading.Timer(hard_exit_after, _hard_exit).start()
    if callable(previous_handler):
        previous_handler(signal.SIGTERM, None)
    else:
        os._exit(0)


def _hard_exit():
    print(f"⛔ Still alive {HARD_EXIT_SECONDS:.0f}s after the stop signal (a thread "
          f"is hanging) — exiting now.", flush=True)
    os._exit(0)


def _install_drain_signal_handler():
    """Replace uvicorn's SIGTERM handler with drain-first. uvicorn's own
    handler closes the listening socket at once, which would make Traefik
    send half the traffic to a refused port for the whole drain."""
    previous = signal.getsignal(signal.SIGTERM)
    loop = asyncio.get_running_loop()

    def on_sigterm():
        global _stopping
        _stopping = True
        _begin_drain("SIGTERM")
        asyncio.ensure_future(_drain_then_exit(previous))

    try:
        loop.add_signal_handler(signal.SIGTERM, on_sigterm)
    except (NotImplementedError, RuntimeError, ValueError) as e:
        print(f"⚠️ Drain-on-SIGTERM unavailable ({e}); jobs will resume on restart instead.")


# Aliases for handover/drain helpers
_claim_instance = _write_instance_marker
_instance_claimed_by_other = _check_instance_marker
_drain_running_jobs = _drain_then_exit
_install_sigterm_drain = _install_drain_signal_handler


def _write_resume_manifest(job_id, cmd, priority, user_id, reservation_id, watermark,
                           webhook_url=None, webhook_secret=None, base_url=None):
    try:
        path = os.path.join(OUTPUT_DIR, job_id, _RESUME_FILE)
        with open(path, "w") as f:
            json.dump({
                "cmd": cmd, "priority": priority,
                "user_id": None if user_id is None else str(user_id),
                "reservation_id": reservation_id,
                "watermark": bool(watermark), "attempts": 0,
                "webhook_url": webhook_url,
                "webhook_secret": webhook_secret,
                "base_url": base_url,
            }, f)
    except Exception as e:
        print(f"⚠️ Could not write resume manifest for {job_id}: {e}")


def _clear_resume_manifest(job_id):
    """Drop the manifest once a job reaches a terminal state, so it is never
    re-run on a later restart. Only an interrupted (still-running) job keeps it."""
    try:
        os.remove(os.path.join(OUTPUT_DIR, job_id, _RESUME_FILE))
    except FileNotFoundError:
        pass
    except Exception as e:
        print(f"⚠️ Could not clear resume manifest for {job_id}: {e}")


def _resume_interrupted_jobs() -> set:
    """Re-enqueue jobs that were mid-processing when the server last stopped.

    Runs after _recover_jobs_from_disk: a job whose clips already finished has a
    metadata JSON and is recovered as 'completed', so we only resume manifests
    with no metadata yet (analysis never finished). Also called periodically
    (_resume_scan): a manifest another instance is heartbeating is left alone
    until that heartbeat goes stale, and a job this instance already holds is
    never enqueued twice.

    Returns the set of reservation ids for every manifest still on disk —
    resumed here or alive on the other instance — so the caller can keep them
    out of the orphaned-reservation refund. Does NO DB work — the DB engine
    isn't up yet at this point in startup. A poison job (too many attempts) is
    simply not resumed; its reservation is then refunded as a normal orphan.
    """
    keep_reservations: set = set()
    try:
        entries = os.listdir(OUTPUT_DIR)
    except FileNotFoundError:
        return keep_reservations
    resumed = 0
    for job_id in entries:
        job_path = os.path.join(OUTPUT_DIR, job_id)
        manifest_path = os.path.join(job_path, _RESUME_FILE)
        if not os.path.isfile(manifest_path):
            continue
        if glob.glob(os.path.join(job_path, "*_metadata.json")):
            # Finished after all — recovered as completed already.
            _clear_resume_manifest(job_id)
            continue
        try:
            with open(manifest_path) as f:
                m = json.load(f)
        except Exception as e:
            print(f"⚠️ Bad resume manifest for {job_id}: {e}")
            continue

        if m.get("reservation_id"):
            keep_reservations.add(str(m["reservation_id"]))
        if job_id in jobs:
            continue  # already ours (queued, running or recovered)
        if _manifest_busy_elsewhere(m):
            continue  # the other instance is on it; we take over if it goes stale

        attempts = int(m.get("attempts", 0)) + 1
        user_id = m.get("user_id")
        reservation_id = m.get("reservation_id")
        if attempts > MAX_RESUME_ATTEMPTS:
            # Poison job: don't resume. Leaving its reservation out of the keep
            # set lets the orphan sweep refund it, and the user can retry by hand.
            print(f"🛑 Job {job_id} exceeded {MAX_RESUME_ATTEMPTS} resume attempts — giving up.")
            _clear_resume_manifest(job_id)
            if reservation_id:
                keep_reservations.discard(str(reservation_id))  # let the sweep refund it
            continue

        # Rebuild env from scratch — the manifest holds no secrets. Managed
        # (cloud) jobs get the server key; self-host falls back to its env key.
        env = os.environ.copy()
        try:
            from cloud import proxy_ledger as _pl
            if BILLING_ENABLED and _pl.budget_exceeded_sync():
                env.pop("PROXY_URL", None)  # daily paid-proxy budget hit
        except Exception:
            pass
        if BILLING_ENABLED and user_id is not None:
            try:
                env["GEMINI_API_KEY"] = managed_keys.gemini_key()
            except Exception:
                pass
        if m.get("watermark"):
            env["WATERMARK"] = "1"
        else:
            env.pop("WATERMARK", None)

        m["attempts"] = attempts
        try:
            with open(manifest_path, "w") as f:
                json.dump(m, f)
        except Exception:
            pass

        jobs[job_id] = {
            'status': 'queued',
            'logs': [f"♻️ Resuming your video after a server update (attempt {attempts})."],
            'cmd': m.get("cmd"),
            'env': env,
            'output_dir': job_path,
            'user_id': None if user_id is None else user_id,
            'reservation_id': reservation_id,
            'watermark': bool(m.get("watermark")),
            'webhook_url': m.get("webhook_url"),
            'webhook_secret': m.get("webhook_secret"),
            'base_url': m.get("base_url"),
        }
        _enqueue_job(job_id, int(m.get("priority", 2)))
        resumed += 1
    if resumed:
        print(f"♻️  Re-enqueued {resumed} interrupted job(s) after restart.")
    return keep_reservations


def _dir_size(path: str) -> int:
    total = 0
    for root, _dirs, files in os.walk(path):
        for f in files:
            try:
                total += os.path.getsize(os.path.join(root, f))
            except OSError:
                pass
    return total


def _enforce_uploads_size_cap():
    """Delete the oldest source uploads while UPLOAD_DIR is over UPLOADS_MAX_GB.

    Sources are only needed while a job runs (and for the preview afterwards),
    but they're the biggest files on disk — up to MAX_FILE_SIZE_MB each.
    """
    cap = UPLOADS_MAX_GB * 1024 ** 3
    if cap <= 0:
        return
    used = _dir_size(UPLOAD_DIR)
    if used <= cap:
        return
    files = []
    for name in os.listdir(UPLOAD_DIR):
        p = os.path.join(UPLOAD_DIR, name)
        if os.path.isfile(p):
            try:
                files.append((os.path.getmtime(p), p, os.path.getsize(p)))
            except OSError:
                pass
    files.sort()
    print(f"🧹 Uploads at {used / 1024**3:.1f} GB (cap {UPLOADS_MAX_GB} GB) — trimming.")
    for _mtime, path, size in files:
        if used <= cap:
            break
        try:
            os.remove(path)
            used -= size
            print(f"🧹 Size cap: removed upload {os.path.basename(path)}")
        except OSError:
            pass


def _enforce_output_size_cap():
    """Delete the oldest job dirs while OUTPUT_DIR is over OUTPUT_MAX_GB."""
    cap = OUTPUT_MAX_GB * 1024 ** 3
    if cap <= 0:
        return
    used = _dir_size(OUTPUT_DIR)
    if used <= cap:
        return
    thumbs = os.path.basename(THUMBNAILS_DIR)
    candidates = []
    for job_id in os.listdir(OUTPUT_DIR):
        if job_id == thumbs:
            continue
        p = os.path.join(OUTPUT_DIR, job_id)
        if os.path.isdir(p):
            try:
                candidates.append((os.path.getmtime(p), p, job_id))
            except OSError:
                pass
    candidates.sort()  # oldest first
    print(f"🧹 Output dir at {used / 1024**3:.1f} GB (cap {OUTPUT_MAX_GB} GB) — trimming.")
    for _mtime, path, job_id in candidates:
        if used <= cap:
            break
        size = _dir_size(path)
        shutil.rmtree(path, ignore_errors=True)
        jobs.pop(job_id, None)
        used -= size
        print(f"🧹 Size cap: purged {job_id} ({size / 1024**2:.0f} MB)")


def _sweep_retained_sources(now=None):
    """Delete retained downloads older than SOURCE_RETENTION_SECONDS.

    Only the ``source_video`` a URL job kept in its own directory: an upload is
    the user's own file and ages out with the job like everything else. Yields
    the job ids it emptied. A no-op unless the knob is set below the job clock.
    """
    if SOURCE_RETENTION_SECONDS >= JOB_RETENTION_SECONDS:
        return
    now = time.time() if now is None else now
    for job_id in os.listdir(OUTPUT_DIR):
        if job_id == os.path.basename(THUMBNAILS_DIR):
            continue
        try:
            metas = glob.glob(os.path.join(OUTPUT_DIR, job_id, "*_metadata.json"))
            if not metas:
                continue
            with open(metas[0]) as f:
                name = json.load(f).get('source_video')
            if not name:
                continue
            src = os.path.join(OUTPUT_DIR, job_id, os.path.basename(name))
            if (os.path.exists(src)
                    and now - os.path.getmtime(src) > SOURCE_RETENTION_SECONDS):
                os.remove(src)
                yield job_id
        except Exception:
            continue


async def cleanup_jobs():
    """Background task to remove old jobs and files."""
    import time
    print("🧹 Cleanup task started.")
    while True:
        try:
            await asyncio.sleep(300)  # Check every 5 minutes
            now = time.time()

            # Simple directory cleanup based on modification time
            # Check OUTPUT_DIR
            for job_id in os.listdir(OUTPUT_DIR):
                # Not a job: the thumbnails dir backs a StaticFiles mount, so
                # deleting it would 500 every /thumbnails request until reboot.
                if job_id == os.path.basename(THUMBNAILS_DIR):
                    continue
                job_path = os.path.join(OUTPUT_DIR, job_id)
                if os.path.isdir(job_path):
                    if now - os.path.getmtime(job_path) > JOB_RETENTION_SECONDS:
                        print(f"🧹 Purging old job: {job_id}")
                        shutil.rmtree(job_path, ignore_errors=True)
                        if job_id in jobs:
                            del jobs[job_id]

            for job_id in _sweep_retained_sources(now):
                print(f"🧹 Dropped retained source for job {job_id}")

            # Hard disk cap.
            _enforce_output_size_cap()
            _enforce_uploads_size_cap()

            # Cleanup SaaSShorts jobs from memory
            try:
                from routers.saasshorts import saas_jobs
                saas_expired = [
                    jid for jid, jdata in list(saas_jobs.items())
                    if jdata.get("status") in ("completed", "failed")
                    and jdata.get("output_dir")
                    and os.path.isdir(jdata["output_dir"])
                    and now - os.path.getmtime(jdata["output_dir"]) > JOB_RETENTION_SECONDS
                ]
                for jid in saas_expired:
                    del saas_jobs[jid]
            except (NameError, ImportError):
                pass

            # Agent upload slots: expire with their file
            for uid in _sweep_pending_uploads(now):
                print(f"🧹 Expired agent upload slot {uid}")

            # Cleanup Uploads
            for filename in os.listdir(UPLOAD_DIR):
                file_path = os.path.join(UPLOAD_DIR, filename)
                try:
                    if now - os.path.getmtime(file_path) > JOB_RETENTION_SECONDS:
                        os.remove(file_path)
                except Exception:
                    pass

        except Exception as e:
            print(f"⚠️ Cleanup error: {e}")


async def process_queue():
    """Background worker to process jobs from the queue with concurrency limit."""
    print(f"🚀 Job Queue Worker started with {MAX_CONCURRENT_JOBS} concurrent slots.")
    while True:
        try:
            # Wait for a job (priority, seq, job_id) — lowest priority first.
            _priority, _seq, job_id = await job_queue.get()

            if _draining:
                # Leave it on disk for the next instance (manifest, no heartbeat).
                print(f"⏸️ Draining — leaving {job_id} for the next instance.")
                job_queue.task_done()
                continue

            # Acquire semaphore slot (waits if max jobs are running)
            await concurrency_semaphore.acquire()
            if _draining:
                concurrency_semaphore.release()
                job_queue.task_done()
                print(f"⏸️ Draining — leaving {job_id} for the next instance.")
                continue
            print(f"🔄 Acquired slot for job: {job_id}")
            _running_jobs.add(job_id)
            _touch_manifest(job_id)

            # Process in background task to not block the loop (allowing other slots to fill)
            asyncio.create_task(run_job_wrapper(job_id))

        except Exception as e:
            print(f"❌ Queue dispatch error: {e}")
            await asyncio.sleep(1)


# Monthly proxy bandwidth counter (in-memory; an alert threshold, not a bill —
# losing it on a deploy just means the alert re-arms from 0 mid-month).
_proxy_month = {"month": None, "bytes": 0, "alerted": False}
PROXY_ALERT_GB = 100


def _job_source_url(job) -> Optional[str]:
    """The ``-u`` argument of the job's main.py command, if it was a URL job."""
    cmd = list((job or {}).get('cmd') or [])
    start = next((i + 1 for i, a in enumerate(cmd) if str(a).endswith('main.py')), 0)
    for i in range(start, len(cmd) - 1):
        if cmd[i] in ('-u', '--url'):
            return cmd[i + 1]
    return None


async def _track_proxy_usage(job_id):
    job = jobs.get(job_id) or {}
    if BILLING_ENABLED and job.get('proxy_route'):
        try:
            from cloud import proxy_ledger as _pl
            await _pl.record_download(job_id, job.get('proxy_route'), _job_source_url(job))
        except Exception as e:
            print(f"⚠️ proxy ledger failed for {job_id}: {e}")
    nbytes = job.get('proxy_bytes') or 0
    if not nbytes:
        return
    month = datetime.now(timezone.utc).strftime("%Y-%m")
    if _proxy_month["month"] != month:
        _proxy_month.update(month=month, bytes=0, alerted=False)
    _proxy_month["bytes"] += nbytes
    gb = _proxy_month["bytes"] / 1e9
    if gb >= PROXY_ALERT_GB and not _proxy_month["alerted"] and _alerts:
        _proxy_month["alerted"] = True
        try:
            await _alerts.send_admin_alert(
                "Proxy bandwidth threshold",
                f"Managed downloads have used {gb:.1f} GB of proxy bandwidth in {month} "
                f"(threshold {PROXY_ALERT_GB} GB). Review free-plan usage.",
            )
        except Exception as e:
            print(f"⚠️ Proxy alert failed: {e}")


async def run_job_wrapper(job_id):
    """Wrapper to run job and release semaphore"""
    try:
        job = jobs.get(job_id)
        if job:
            await run_job(job_id, job)
    except Exception as e:
        print(f"❌ Job wrapper error {job_id}: {e}")
    finally:
        _clear_resume_manifest(job_id)
        await _settle_reservation(job_id)
        await _archive_managed_job(job_id)
        await _notify_job_webhook(job_id)
        await _record_job_alert(job_id)
        await _track_proxy_usage(job_id)
        await _notify_clips_ready(job_id)
        await _notify_clip_activity(job_id)
        _running_jobs.discard(job_id)
        concurrency_semaphore.release()
        job_queue.task_done()
        print(f"✅ Released slot for job: {job_id}")


async def _archive_managed_job(job_id):
    if not BILLING_ENABLED:
        return
    job = jobs.get(job_id) or {}
    if not job.get('user_id') or job.get('status') != 'completed':
        return
    clips = (job.get('result') or {}).get('clips') or []
    if not clips:
        return
    try:
        await cloud.videos.archive_job(job['user_id'], job_id, clips, job['output_dir'])
    except Exception as e:
        print(f"⚠️  R2 archive error for {job_id}: {e}")


def _archive_clip_edit_bg(job_id: str, clip_index: int, filename: str):
    """Fire-and-forget R2 re-archive of an edited clip (managed jobs only).

    Keeps the user's durable library (history/projects) pointing at the current
    version of each clip without blocking the edit response."""
    if not BILLING_ENABLED:
        return
    user_id = (jobs.get(job_id) or {}).get('user_id')
    if not user_id:
        return
    output_dir = os.path.join(OUTPUT_DIR, job_id)

    async def _run():
        try:
            await cloud.videos.archive_clip_edit(user_id, job_id, clip_index, output_dir, filename)
        except Exception as e:
            print(f"⚠️  R2 edit archive error for {job_id}: {e}")

    asyncio.create_task(_run())


async def _notify_clips_ready(job_id):
    """Email the owner when their clips finish — processing takes minutes, so
    this lets them close the tab. Once per job (email_sent flag)."""
    if not BILLING_ENABLED:
        return
    job = jobs.get(job_id) or {}
    if not job.get('user_id') or job.get('status') != 'completed' or job.get('email_sent'):
        return
    clips = (job.get('result') or {}).get('clips') or []
    if not clips:
        return
    job['email_sent'] = True
    try:
        from cloud.database import session as cloud_session
        from cloud.models import User
        from cloud.emails import send_clips_ready_email
        async with cloud_session() as s:
            user = await s.get(User, job['user_id'])
        if not user or not user.email:
            return
        title = clips[0].get('video_title_for_youtube_short') or clips[0].get('title') or "Your video"
        await send_clips_ready_email(user.email, title, len(clips),
                                     f"{_cloud_config.settings.frontend_url}/#app")
    except Exception as e:
        print(f"⚠️  Clips-ready email error for {job_id}: {e}")


async def _notify_clip_activity(job_id):
    """Telegram pulse when a PAID user's clips are created. Free-tier activity
    (including first clips) is deliberately silent: at current signup volume it
    drowned the ops channel without being actionable.
    Telegram-only (best effort, no email)."""
    if not BILLING_ENABLED:
        return
    job = jobs.get(job_id) or {}
    if not job.get('user_id') or job.get('status') != 'completed':
        return
    clips = (job.get('result') or {}).get('clips') or []
    if not clips:
        return
    try:
        from cloud.database import session as cloud_session
        from cloud.models import User
        from cloud import metering
        async with cloud_session() as s:
            user = await s.get(User, job['user_id'])
            if not user:
                return
            sub = await metering._active_subscription(s, user.id)
        if sub is None:
            return
        title = clips[0].get('video_title_for_youtube_short') or clips[0].get('title') or "video"
        n = len(clips)
        await _alerts.send_telegram(
            f"🎬 Clips created\n{user.email} ({sub.plan}) — “{title}” ({n} clip{'s' if n != 1 else ''})")
    except Exception as e:
        print(f"⚠️  Clip-activity notify error for {job_id}: {e}")


_ERROR_MARKERS = ("❌", "ERROR:", "Error:", "Traceback", "FATAL", "Exception",
                  "Process failed with exit code", "No metadata file generated",
                  "Execution error:")


def _job_error_text(logs) -> str:
    """The lines that explain WHY a job failed, for the alert's classifier."""
    recovered = any("Download succeeded" in ln for ln in logs)
    hits = [ln for ln in logs
            if any(m in ln for m in _ERROR_MARKERS)
            and not (recovered and "Download attempt" in ln)]
    if not hits:
        return " ".join(logs[-10:])  # nothing recognisable — fall back to the tail
    return " ".join(hits[-6:])


async def _record_job_alert(job_id):
    if not BILLING_ENABLED:
        return
    job = jobs.get(job_id) or {}
    if not job.get('user_id'):
        return  # only track managed jobs
    ok = job.get('status') == 'completed'
    err = "" if ok else _job_error_text(job.get('logs', []))
    try:
        await _alerts.record_job_outcome(ok, err)
    except Exception as e:
        print(f"⚠️  Alert recording error for {job_id}: {e}")
    await _track_job_outcome(job, ok, err)


async def _track_job_outcome(job, ok, err):
    """Report the job to OpenPanel, with the user's job index."""
    try:
        from cloud import analytics as _an
        from sqlalchemy import text as _sa_text
        from cloud import database as _db
        user_id = job.get('user_id')
        job_index = None
        try:
            async with _db.session() as s:
                job_index = (await s.execute(_sa_text(
                    "select count(*) from usage_ledger "
                    "where user_id = :uid and job_type = 'process'"),
                    {"uid": user_id})).scalar()
        except Exception:
            pass  # an index we cannot read is not worth failing a job over
        clips = len(((job.get('result') or {}).get('clips')) or [])
        _an.track(
            "ClipsDelivered" if ok else "JobFailed",
            user_id=user_id,
            job_index=job_index,
            clips=clips if ok else None,
            plan=job.get('user_plan'),
            source="url" if job.get('url') else "upload",
            reason=(_alerts._classify_failure(err) if not ok and err else None),
        )
    except Exception as e:
        print(f"⚠️  Analytics error: {e}")


# --- Job completion webhooks --------------------------------------------------
WEBHOOK_TIMEOUT = 10.0
WEBHOOK_TIMEOUT_SECONDS = WEBHOOK_TIMEOUT
WEBHOOK_RETRY_DELAYS = (0, 10, 60)  # seconds before each attempt
WEBHOOK_RETRIES = WEBHOOK_RETRY_DELAYS


def _sign_webhook(body: bytes, secret: str) -> str:
    import hmac as _hmac
    import hashlib as _hashlib
    return "sha256=" + _hmac.new(secret.encode(), body, _hashlib.sha256).hexdigest()


async def _webhook_clip_entries(job_id, job):
    """The payload's clip list: absolute URLs, plus durable R2 links when the
    job was archived."""
    base = (job.get('base_url') or os.environ.get("PUBLIC_API_URL", "")).rstrip("/")
    clips = (job.get('result') or {}).get('clips') or []
    entries = []
    for i, clip in enumerate(clips):
        rel = clip.get('video_url') or ""
        entries.append({
            "index": i,
            "title": clip.get('title') or clip.get('video_title_for_youtube_short'),
            "video_url": f"{base}{rel}" if rel.startswith("/") and base else rel,
        })
    if BILLING_ENABLED and job.get('user_id'):
        try:
            from sqlalchemy import select as _select
            from cloud.database import session as cloud_session
            from cloud.models import UserVideo
            from cloud import storage as _storage
            async with cloud_session() as s:
                vids = list((await s.execute(
                    _select(UserVideo).where(UserVideo.job_id == job_id)
                )).scalars())
            for v in vids:
                if v.clip_index is not None and v.clip_index < len(entries):
                    entries[v.clip_index]["download_url"] = _storage.presigned_get(
                        v.r2_key, expires=24 * 3600)
        except Exception as e:
            print(f"⚠️ Webhook R2 links failed for {job_id}: {e}")
    return entries


async def _deliver_webhook(url, body: bytes, secret):
    headers = {"Content-Type": "application/json", "User-Agent": "ShortsCraft-Webhook/1.0"}
    if secret:
        headers["X-ShortsCraft-Signature"] = _sign_webhook(body, secret)
    from services.security_utils import assert_public_url, UnsafeURLError
    loop = asyncio.get_event_loop()
    for attempt, delay in enumerate(WEBHOOK_RETRY_DELAYS, 1):
        if delay:
            await asyncio.sleep(delay)
        try:
            # Re-resolve on every attempt: the submit-time check is stale by now.
            await loop.run_in_executor(None, assert_public_url, url)
            async with httpx.AsyncClient(timeout=WEBHOOK_TIMEOUT,
                                         follow_redirects=False) as client:
                resp = await client.post(url, content=body, headers=headers)
            if resp.status_code < 300:
                print(f"🪝 Webhook delivered to {url} (attempt {attempt})")
                return
            print(f"⚠️ Webhook attempt {attempt} to {url}: HTTP {resp.status_code}")
        except UnsafeURLError as e:
            print(f"🛑 Webhook URL no longer safe, dropping: {e}")
            return
        except Exception as e:
            print(f"⚠️ Webhook attempt {attempt} to {url} failed: {e}")
    print(f"❌ Webhook to {url} gave up after {len(WEBHOOK_RETRY_DELAYS)} attempts.")


async def _notify_job_webhook(job_id):
    """Fire the caller's webhook for a terminal job."""
    job = jobs.get(job_id) or {}
    url = job.get('webhook_url')
    if not url or job.get('webhook_sent'):
        return
    job['webhook_sent'] = True
    completed = job.get('status') == 'completed'
    payload = {
        "event": "job.completed" if completed else "job.failed",
        "job_id": job_id,
        "status": job.get('status'),
        "clips": (await _webhook_clip_entries(job_id, job)) if completed else [],
    }
    if not completed:
        payload["error"] = _job_error_text(job.get('logs', []))[-500:]
    body = json.dumps(payload).encode()
    asyncio.create_task(_deliver_webhook(url, body, job.get('webhook_secret')))


async def _settle_reservation(job_id):
    if not BILLING_ENABLED:
        return
    job = jobs.get(job_id) or {}
    reservation_id = job.get('reservation_id')
    if not reservation_id:
        return
    try:
        if job.get('status') == 'completed':
            await cloud.metering.commit_reservation(reservation_id)
        else:
            await cloud.metering.release_reservation(reservation_id)
    except Exception as e:
        print(f"⚠️  Reservation settle error for {job_id}: {e}")


def _owned_by(record, uid: str) -> bool:
    owner = record.get('user_id') if isinstance(record, dict) else None
    return owner is not None and str(owner) == uid


def _safe_under(base_dir: str, user_rel_path: str) -> Optional[str]:
    """Resolve ``user_rel_path`` under ``base_dir`` and reject path traversal.

    Returns the absolute path only if it stays inside ``base_dir`` (after
    following ``..``); otherwise None. Used to sanitize client-supplied file
    references so ``../../.env`` can't escape the output directories.
    """
    base = os.path.realpath(base_dir)
    target = os.path.realpath(os.path.join(base, user_rel_path))
    if target == base or target.startswith(base + os.sep):
        return target
    return None


def _rm_under(base_dir: str, relative: str):
    """Remove a file or directory, refusing anything that escapes ``base_dir``."""
    target = _safe_under(base_dir, relative)
    if not target or target == os.path.realpath(base_dir):
        return
    if os.path.isdir(target):
        shutil.rmtree(target, ignore_errors=True)
    else:
        try:
            os.remove(target)
        except OSError:
            pass


def _purge_local_jobs_for_user(user_id) -> int:
    """Delete this user's working files and in-memory records from local disk."""
    uid = str(user_id)
    removed = 0

    job_ids = {jid for jid, job in list(jobs.items()) if _owned_by(job, uid)}
    thumbs_dir_name = os.path.basename(THUMBNAILS_DIR)
    try:
        entries = os.listdir(OUTPUT_DIR)
    except OSError:
        entries = []
    for job_id in entries:
        if job_id == thumbs_dir_name:
            continue
        try:
            with open(os.path.join(OUTPUT_DIR, job_id, ".owner")) as f:
                if f.read().strip() == uid:
                    job_ids.add(job_id)
        except OSError:
            continue

    for job_id in job_ids:
        _rm_under(OUTPUT_DIR, job_id)
        jobs.pop(job_id, None)
        for path in glob.glob(os.path.join(UPLOAD_DIR, f"{glob.escape(job_id)}_*")):
            try:
                os.remove(path)
            except OSError:
                pass
        removed += 1

    try:
        from routers.saasshorts import saas_jobs
    except ImportError:
        saas_jobs = {}

    for jid, job in list(saas_jobs.items()):
        if not _owned_by(job, uid):
            continue
        out = job.get('output_dir')
        if out:
            _rm_under(OUTPUT_DIR, os.path.basename(out))
        saas_jobs.pop(jid, None)
        removed += 1

    for sid, sess in list(thumbnail_sessions.items()):
        if not _owned_by(sess, uid):
            continue
        _rm_under(THUMBNAILS_DIR, sid)
        video_path = sess.get('video_path')
        if video_path:
            _rm_under(UPLOAD_DIR, os.path.basename(video_path))
        thumbnail_sessions.pop(sid, None)
        removed += 1

    if removed:
        print(f"🗑️  Purged {removed} local work item(s) for erased user {uid}.")
    return removed


class ProcessRequest(BaseModel):
    url: str


# Masks user:password credentials embedded in any URL
_CREDENTIAL_URL_RE = re.compile(r'(\w+://)[^:/@\s]+:[^@/\s]+@')


def _scrub_secrets(line: str) -> str:
    return _CREDENTIAL_URL_RE.sub(r'\1***:***@', line)


_TRACKING_STRATEGIES = {
    'TRACK', 'GENERAL', 'SPLIT', 'WIDE', 'SCREENCAST', 'INSET', 'ALTERNATE'
}


def _tracking_box(value):
    """Validate one normalized telemetry rectangle for the public job view."""
    if not isinstance(value, dict):
        return None
    try:
        box = {key: float(value[key]) for key in ('x', 'y', 'width', 'height')}
    except (KeyError, TypeError, ValueError):
        return None
    if not all(math.isfinite(number) for number in box.values()):
        return None
    box = {key: max(0.0, min(1.0, number)) for key, number in box.items()}
    box['width'] = min(box['width'], 1.0 - box['x'])
    box['height'] = min(box['height'], 1.0 - box['y'])
    if box['width'] <= 0 or box['height'] <= 0:
        return None
    return box


def _parse_tracking_payload(raw: str):
    """Parse and constrain a TRACKING marker emitted by the render subprocess."""
    try:
        source = json.loads(raw)
        clip_index = max(0, int(source.get('clip_index', 0)))
        frame = max(0, int(source.get('frame', 0)))
        source_time = max(0.0, float(source.get('source_time', 0)))
    except (AttributeError, TypeError, ValueError, json.JSONDecodeError):
        return None
    if not math.isfinite(source_time):
        return None

    strategy = str(source.get('strategy', 'TRACK')).upper()
    if strategy not in _TRACKING_STRATEGIES:
        strategy = 'TRACK'

    source_faces = source.get('faces')
    if not isinstance(source_faces, list):
        source_faces = []
    faces = []
    for index, source_face in enumerate(source_faces[:8]):
        face = _tracking_box(source_face)
        if face is None:
            continue
        try:
            face['id'] = max(1, int(source_face.get('id', index + 1)))
        except (TypeError, ValueError):
            face['id'] = index + 1
        face['active'] = bool(source_face.get('active', False))
        faces.append(face)

    return {
        'clip_index': clip_index,
        'frame': frame,
        'source_time': round(source_time, 3),
        'strategy': strategy,
        'faces': faces,
        'crop': _tracking_box(source.get('crop')),
    }


_SENSITIVE_LOG_RE = re.compile(
    r'proxy|yt[-_ ]?dlp|youtube-?dl|cookie|residential|po[_ ]?token'
    r'|player_client|extractor|\bdownload|descarg'
    r'|gemini|openai|anthropic|\bflash\b|\bmodel\b|token|thinking'
    r'|\bcost\b|\$\s*[0-9]|scoring window|shortlist',
    re.IGNORECASE,
)


def _visible_logs(logs):
    """Logs to surface to the client."""
    if not BILLING_ENABLED or DEBUG_LOGS:
        return logs
    from services.log_view import friendly_logs
    return friendly_logs(logs)


def enqueue_output(out, job_id):
    """Reads output from a subprocess and appends it to jobs logs."""
    try:
        for line in iter(out.readline, b''):
            try:
                decoded_line = _scrub_secrets(line.decode('utf-8', errors='replace').strip())
                if decoded_line:
                    if decoded_line.startswith("CLIP_READY "):
                        try:
                            _, index, filename = decoded_line.split(" ", 2)
                            if job_id in jobs:
                                jobs[job_id].setdefault('ready_files', {})[int(index)] = filename
                        except ValueError:
                            pass
                        continue
                    if decoded_line.startswith("TRACKING "):
                        payload = _parse_tracking_payload(decoded_line[len("TRACKING "):])
                        if payload is not None and job_id in jobs:
                            sequence = jobs[job_id].get('tracking_sequence', 0) + 1
                            jobs[job_id]['tracking_sequence'] = sequence
                            snapshot = {**payload, 'sequence': sequence}
                            jobs[job_id]['tracking'] = snapshot
                            timeline = jobs[job_id].setdefault('tracking_timeline', [])
                            timeline.append(snapshot)
                            if len(timeline) > 10000:
                                del timeline[:-10000]
                        continue
                    if decoded_line.startswith("PROXY_BYTES="):
                        try:
                            if job_id in jobs:
                                jobs[job_id]['proxy_bytes'] = int(decoded_line.split("=", 1)[1])
                        except ValueError:
                            pass
                        continue
                    if decoded_line.startswith("PROXY_ROUTE="):
                        try:
                            from cloud import proxy_ledger as _pl
                            route = _pl.parse_route_line(decoded_line)
                            if route is not None and job_id in jobs:
                                jobs[job_id]['proxy_route'] = route
                        except Exception:
                            pass
                        continue
                    print(f"📝 [Job Output] {decoded_line}")
                    if job_id in jobs:
                        jobs[job_id]['logs'].append(decoded_line)
            except Exception as e:
                print(f"⚠️ [Job {job_id}] Error reading log line: {e}")
    except Exception as e:
        print(f"Error reading output for job {job_id}: {e}")
    finally:
        out.close()


async def run_job(job_id, job_data):
    """Executes the subprocess for a specific job."""
    cmd = job_data['cmd']
    env = job_data.get('env')
    if env is None:
        env = os.environ.copy()
        job_data['env'] = env
    env["PYTHONUNBUFFERED"] = "1"
    output_dir = job_data['output_dir']

    job = jobs.get(job_id) or {}
    if job.get('status') in ('failed', 'cancelled'):
        print(f"🛑 [run_job] Job {job_id} was already {job.get('status')} before starting. Skipping.")
        return

    jobs[job_id]['status'] = 'processing'
    jobs[job_id]['logs'].append("Job started by worker.")
    print(f"🎬 [run_job] Executing command for {job_id}: {' '.join(cmd)}")

    try:
        process = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,  # Merge stderr to stdout
            env=env,
            cwd=os.getcwd()
        )
        jobs[job_id]['process'] = process

        t_log = threading.Thread(target=enqueue_output, args=(process.stdout, job_id))
        t_log.daemon = True
        t_log.start()

        start_wait = time.time()
        last_heartbeat = time.time()
        while process.poll() is None:
            await asyncio.sleep(2)
            if time.time() - last_heartbeat >= HEARTBEAT_EVERY:
                _touch_manifest(job_id)
                last_heartbeat = time.time()

            try:
                target_json, data = _pick_metadata_json(output_dir)
                if target_json and data:
                    base_name = os.path.basename(target_json).replace('_metadata.json', '')
                    clips = data.get('shorts', [])
                    cost_analysis = data.get('cost_analysis')

                    ready_files = (jobs.get(job_id) or {}).get('ready_files') or {}
                    ready_clips = []
                    for i, clip in enumerate(clips):
                        clip_filename = ready_files.get(i)
                        if not clip_filename:
                            continue
                        clip_path = os.path.join(output_dir, clip_filename)
                        if os.path.exists(clip_path) and os.path.getsize(clip_path) > 0:
                            clip['video_url'] = _clip_video_url(job_id, clip_filename)
                            ready_clips.append(clip)

                    if ready_clips:
                        jobs[job_id]['result'] = {'clips': ready_clips, 'cost_analysis': cost_analysis}
            except Exception:
                pass

        returncode = process.returncode

        if returncode == 0:
            jobs[job_id]['status'] = 'completed'
            jobs[job_id]['logs'].append("Process finished successfully.")

            if not BILLING_ENABLED:
                loop = asyncio.get_event_loop()
                loop.run_in_executor(None, upload_job_artifacts, output_dir, job_id)

            target_json, data = _pick_metadata_json(output_dir)
            if not target_json:
                if _relocate_root_job_artifacts(job_id, output_dir):
                    target_json, data = _pick_metadata_json(output_dir)
            if target_json:
                base_name = os.path.basename(target_json).replace('_metadata.json', '')
                clips = data.get('shorts', [])
                cost_analysis = data.get('cost_analysis')

                for i, clip in enumerate(clips):
                    clip_filename = _canonical_clip_file(output_dir, base_name, i)
                    clip['video_url'] = _clip_video_url(job_id, clip_filename)
                    mp4_full = os.path.join(output_dir, clip_filename) if clip_filename else None
                    thumb = _get_or_create_thumbnail(output_dir, job_id, i, mp4_full)
                    clip['thumbnail_url'] = thumb or f"/videos/{job_id}/thumb_clip_{i + 1}.jpg"
                    if clip.get('end') is not None and clip.get('start') is not None:
                        clip['duration'] = round(float(clip['end']) - float(clip['start']), 2)

                _get_or_create_landscape_cover(output_dir, job_id)

                jobs[job_id]['result'] = {'clips': clips, 'cost_analysis': cost_analysis}
                if AUTH_ENABLED:
                    try:
                        from cloud import persistence
                        _loop = asyncio.get_event_loop()
                        _loop.create_task(persistence.update_job_status(job_id, status="completed", progress=100, cost_analysis=cost_analysis))
                        _loop.create_task(persistence.save_job_clips(job_id, clips))
                        _loop.create_task(persistence.append_job_log(job_id, "Process finished successfully."))
                    except Exception as _dbe:
                        print(f"⚠️ Could not sync completed job {job_id} to DB: {_dbe}")
            else:
                jobs[job_id]['status'] = 'failed'
                jobs[job_id]['logs'].append("No metadata file generated.")
                if AUTH_ENABLED:
                    try:
                        from cloud import persistence
                        _loop = asyncio.get_event_loop()
                        _loop.create_task(persistence.update_job_status(job_id, status="failed", error_message="No metadata file generated."))
                    except Exception:
                        pass
        else:
            jobs[job_id]['status'] = 'failed'
            jobs[job_id]['logs'].append(_scrub_secrets(f"Process failed with exit code {returncode}"))
            if AUTH_ENABLED:
                try:
                    from cloud import persistence
                    _loop = asyncio.get_event_loop()
                    _loop.create_task(persistence.update_job_status(job_id, status="failed", error_message=f"Exit code {returncode}"))
                except Exception:
                    pass

    except Exception as e:
        jobs[job_id]['status'] = 'failed'
        jobs[job_id]['logs'].append(_scrub_secrets(f"Execution error: {str(e)}"))


async def _probe_youtube_quality(url: str) -> dict:
    """Run quality_probe.py in a worker thread; {} on any failure (fail-open)."""
    def _run():
        try:
            proc = subprocess.run(
                [sys.executable, QUALITY_PROBE_SCRIPT, "--url", url],
                capture_output=True, timeout=75,
            )
            return json.loads(proc.stdout.decode(errors="replace").strip() or "{}")
        except Exception as e:
            print(f"⚠️ Quality probe failed ({e}); starting job without gate.")
            return {}

    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(None, _run)


def _media_duration_seconds(path: str) -> float:
    """Container duration via ffprobe; 0.0 on any failure (fail-open)."""
    try:
        proc = subprocess.run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration",
             "-of", "csv=p=0", path],
            capture_output=True, timeout=30)
        return float(proc.stdout.decode().strip() or 0)
    except Exception:
        return 0.0


def _reject_short_source(duration: float):
    raise HTTPException(status_code=400, detail=(
        f"This video is only {int(duration)}s long — clip generation needs at "
        f"least {MIN_SOURCE_SECONDS}s of material to cut from. It already is "
        f"short-form content."))


LAYOUT_ENV = {
    "split": "SPLIT_LAYOUT",          # two speakers stacked
    "screencast": "SCREENCAST_LAYOUT",  # slides/screen share over the speaker
    "speaker_cut": "SPEAKER_CUT",     # hard cuts to whoever is talking
    "punch_in": "PUNCH_IN",           # small push on the clip's beats
    "dynamic": "PUNCH_IN",            # alias for punch_in from studio UI
    "side_punch": "SIDE_PUNCH",       # punch left, captions in the open right side
}

LAYOUT_IMPLIES = {
    "split": ["SPEAKER_SIGNAL"],
    "speaker_cut": ["SPEAKER_SIGNAL"],
    "side_punch": ["PUNCH_IN"],
}

pending_uploads: Dict[str, Dict] = {}
UPLOAD_TTL_SECONDS = int(os.environ.get("UPLOAD_TTL_SECONDS", str(6 * 3600)))


def _upload_url_base(request):
    return os.environ.get("PUBLIC_API_URL", "").rstrip("/") or str(request.base_url).rstrip("/")


@router.post("/api/uploads")
async def create_upload(request: Request):
    """Reserve an upload slot. Body (JSON, optional): {"filename": "..."}."""
    user_id = await _owner_id(request)
    if BILLING_ENABLED and user_id is None:
        raise HTTPException(status_code=401, detail="Sign in or use an API key to upload")
    try:
        body = await request.json()
    except Exception:
        body = {}
    filename = os.path.basename(str((body or {}).get("filename") or "video.mp4")) or "video.mp4"
    upload_id = str(uuid.uuid4())
    pending_uploads[upload_id] = {
        "user_id": user_id,
        "filename": filename,
        "path": os.path.join(UPLOAD_DIR, f"pending_{upload_id}_{filename}"),
        "created": time.time(),
        "bytes": 0,
        "complete": False,
    }
    return {
        "upload_id": upload_id,
        "upload_url": f"{_upload_url_base(request)}/api/uploads/{upload_id}",
        "method": "PUT",
        "max_mb": MAX_FILE_SIZE_MB,
        "expires_in": UPLOAD_TTL_SECONDS,
        "hint": "PUT the raw video bytes to upload_url (e.g. curl -T video.mp4 <upload_url>), "
                "then call /api/process (or the process_video tool) with this upload_id. "
                "The slot and file are deleted after expires_in seconds if unused, or "
                "DELETE this URL to drop them sooner.",
    }


@router.put("/api/uploads/{upload_id}")
async def put_upload(upload_id: str, request: Request):
    """Receive the raw video body for a reserved slot. Streams to disk, capped
    at MAX_FILE_SIZE_MB; a second PUT replaces the first."""
    slot = pending_uploads.get(upload_id)
    if not slot or time.time() - slot["created"] > UPLOAD_TTL_SECONDS:
        pending_uploads.pop(upload_id, None)
        raise HTTPException(status_code=404, detail="Unknown or expired upload_id")
    limit_bytes = MAX_FILE_SIZE_MB * 1024 * 1024
    size = 0
    with open(slot["path"], "wb") as out:
        async for chunk in request.stream():
            size += len(chunk)
            if size > limit_bytes:
                out.close()
                os.remove(slot["path"])
                raise HTTPException(status_code=413, detail=f"File too large. Max size {MAX_FILE_SIZE_MB}MB")
            out.write(chunk)
    if size == 0:
        os.remove(slot["path"])
        raise HTTPException(status_code=400, detail="Empty body")
    slot.update({"bytes": size, "complete": True})
    duration = await asyncio.get_event_loop().run_in_executor(None, _media_duration_seconds, slot["path"])
    if duration <= 0:
        os.remove(slot["path"])
        slot["complete"] = False
        raise HTTPException(status_code=400, detail="The body is not a readable video file")
    return {"upload_id": upload_id, "bytes": size, "duration_seconds": round(duration, 1),
            "hint": "Now call /api/process with upload_id."}


@router.post("/api/uploads/{upload_id}/chunk")
async def upload_chunk(
    upload_id: str,
    request: Request,
    offset: int = 0,
    final: bool = False,
):
    """Append a binary chunk at ``offset`` to a reserved upload slot.

    Supports idempotent retries at the same offset so unstable tunnels
    (Cloudflare 100 MB cap, Pinggy, Ngrok) can reliably upload multi-GB files.
    """
    slot = pending_uploads.get(upload_id)
    if not slot or time.time() - slot["created"] > UPLOAD_TTL_SECONDS:
        pending_uploads.pop(upload_id, None)
        raise HTTPException(status_code=404, detail="Unknown or expired upload_id")
    if BILLING_ENABLED and slot.get("user_id") != await _owner_id(request):
        raise HTTPException(status_code=403, detail="Not authorized for this upload_id")
    if offset < 0:
        raise HTTPException(status_code=400, detail="offset must be >= 0")

    current_bytes = int(slot.get("bytes") or 0)
    if offset > current_bytes:
        raise HTTPException(
            status_code=409,
            detail=f"Out-of-order chunk offset {offset} (expected <= {current_bytes})",
        )

    limit_bytes = MAX_FILE_SIZE_MB * 1024 * 1024
    path = slot["path"]
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    mode = "r+b" if os.path.exists(path) else "wb"
    written = 0

    with open(path, mode) as out:
        out.seek(offset)
        async for piece in request.stream():
            if not piece:
                continue
            written += len(piece)
            if offset + written > limit_bytes:
                out.close()
                try:
                    os.remove(path)
                except OSError:
                    pass
                pending_uploads.pop(upload_id, None)
                raise HTTPException(status_code=413, detail=f"File too large. Max size {MAX_FILE_SIZE_MB}MB")
            out.write(piece)

    new_size = max(current_bytes, offset + written)
    slot["bytes"] = new_size
    slot["created"] = time.time()

    if not final:
        return {"upload_id": upload_id, "bytes": new_size, "complete": False}

    if new_size == 0 or not os.path.exists(path):
        raise HTTPException(status_code=400, detail="Empty upload")

    duration = await asyncio.get_event_loop().run_in_executor(None, _media_duration_seconds, path)
    if duration <= 0:
        try:
            os.remove(path)
        except OSError:
            pass
        slot["complete"] = False
        raise HTTPException(status_code=400, detail="The uploaded file is not a readable video file")

    slot["complete"] = True
    return {
        "upload_id": upload_id,
        "bytes": new_size,
        "complete": True,
        "duration_seconds": round(duration, 1),
        "hint": "Now call /api/process with upload_id.",
    }


@router.delete("/api/uploads/{upload_id}")
async def delete_upload(upload_id: str, request: Request):
    """Drop a slot and its file before it expires (owner only in cloud mode)."""
    slot = pending_uploads.get(upload_id)
    if not slot or (BILLING_ENABLED and slot.get("user_id") != await _owner_id(request)):
        raise HTTPException(status_code=404, detail="Unknown or expired upload_id")
    pending_uploads.pop(upload_id, None)
    try:
        os.remove(slot["path"])
    except OSError:
        pass
    return {"deleted": upload_id}


def _sweep_pending_uploads(now=None):
    """Expire agent upload slots older than UPLOAD_TTL_SECONDS (file included).
    Returns the ids removed. Called from the cleanup loop; pure enough to test."""
    now = now or time.time()
    gone = []
    for uid, slot in list(pending_uploads.items()):
        if now - slot["created"] > UPLOAD_TTL_SECONDS:
            pending_uploads.pop(uid, None)
            try:
                os.remove(slot["path"])
            except OSError:
                pass
            gone.append(uid)
    return gone


def _take_pending_upload(upload_id, user_id):
    """The completed upload for this caller, or an HTTPException."""
    slot = pending_uploads.get(upload_id)
    if not slot or (BILLING_ENABLED and slot.get("user_id") != user_id):
        raise HTTPException(status_code=404, detail="Unknown or expired upload_id")
    if not slot.get("complete") or not os.path.exists(slot["path"]):
        raise HTTPException(status_code=409, detail="Upload not received yet: PUT the video to upload_url first")
    return slot


def layout_env(requested, side_punch=None):
    """Env overrides for the layouts this job allows."""
    env = {}

    items = []
    if isinstance(requested, str):
        cleaned = requested.strip()
        if cleaned.startswith("[") and cleaned.endswith("]"):
            try:
                parsed = json.loads(cleaned)
                if isinstance(parsed, list):
                    items.extend(parsed)
                else:
                    items.append(parsed)
            except Exception:
                items.extend([x.strip() for x in cleaned.strip("[]").split(",") if x.strip()])
        else:
            items.extend([x.strip() for x in cleaned.split(",") if x.strip()])
    elif isinstance(requested, (list, tuple, set)):
        for entry in requested:
            if isinstance(entry, str):
                cleaned = entry.strip()
                if cleaned.startswith("[") and cleaned.endswith("]"):
                    try:
                        parsed = json.loads(cleaned)
                        if isinstance(parsed, list):
                            items.extend(parsed)
                        else:
                            items.append(parsed)
                    except Exception:
                        items.extend([x.strip() for x in cleaned.strip("[]").split(",") if x.strip()])
                elif "," in cleaned:
                    items.extend([x.strip() for x in cleaned.split(",") if x.strip()])
                elif cleaned:
                    items.append(cleaned)
            elif entry:
                items.append(entry)
    elif requested:
        items.append(requested)

    if side_punch is not None:
        is_sp = str(side_punch).strip().lower() in ("1", "true", "yes") if not isinstance(side_punch, bool) else side_punch
        if is_sp and "side_punch" not in [str(x).strip().lower() for x in items]:
            items.append("side_punch")

    for name in items:
        key = str(name).strip().lower()
        if key == "auto":
            env["AUTO_LAYOUT"] = "1"
            continue
        if key in ("none", "speaker"):
            env["AUTO_LAYOUT"] = "0"
            continue
        var = LAYOUT_ENV.get(key)
        if not var:
            continue
        env[var] = "1"
        for extra in LAYOUT_IMPLIES.get(key, []):
            env[extra] = "1"
    return env


@router.post("/api/process")
async def process_endpoint(
    request: Request,
    file: Optional[UploadFile] = File(None),
    url: Optional[str] = Form(None),
    acknowledged: Optional[str] = Form(None),
    output_format: Optional[str] = Form(None),
    layouts: Optional[str] = Form(None),
    layout: Optional[str] = Form(None),
    side_punch: Optional[str] = Form(None),
    force_low_quality: Optional[str] = Form(None),
    webhook_url: Optional[str] = Form(None),
    webhook_secret: Optional[str] = Form(None),
    target_clips: Optional[str] = Form(None),
    clip_min_seconds: Optional[str] = Form(None),
    clip_max_seconds: Optional[str] = Form(None),
    auto_hook: Optional[str] = Form(None),
    auto_hook_style: Optional[str] = Form(None),
    motion_graphics: Optional[str] = Form(None),
    thumbnail_session_id: Optional[str] = Form(None),
    captions: Optional[str] = Form(None),
    caption_preset: Optional[str] = Form(None),
    curation_focus: Optional[str] = Form(None),
    language: Optional[str] = Form(None),
    upload_id: Optional[str] = Form(None),
    llm_provider: Optional[str] = Form(None),
    llm_base_url: Optional[str] = Form(None),
    llm_model: Optional[str] = Form(None),
    llm_api_key: Optional[str] = Form(None),
    topic_focus: Optional[str] = Form(None),
    hypit_blueprint: Optional[str] = Form(None),
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    api_key = await resolve_gemini(request)

    req_llm_provider = request.headers.get("X-LLM-Provider") or llm_provider
    req_llm_base_url = request.headers.get("X-LLM-Base-Url") or llm_base_url
    req_llm_model = request.headers.get("X-LLM-Model") or llm_model
    req_llm_api_key = request.headers.get("X-LLM-Api-Key") or llm_api_key

    ack_flag = str(acknowledged).lower() in ("1", "true", "yes")
    paid_allowed = True
    force_low = str(force_low_quality).lower() in ("1", "true", "yes")

    content_type = request.headers.get("content-type", "")
    if "application/json" in content_type:
        body = await request.json()
        url = body.get("url")
        ack_flag = bool(body.get("acknowledged"))
        force_low = bool(body.get("force_low_quality"))
        output_format = body.get("output_format")
        layouts = body.get("layouts")
        if not layout:
            layout = body.get("layout")
        if side_punch is None and "side_punch" in body:
            side_punch = body.get("side_punch")
        webhook_url = body.get("webhook_url")
        webhook_secret = body.get("webhook_secret")
        target_clips = body.get("target_clips")
        clip_min_seconds = body.get("clip_min_seconds")
        clip_max_seconds = body.get("clip_max_seconds")
        auto_hook = body.get("auto_hook")
        auto_hook_style = body.get("auto_hook_style")
        if motion_graphics is None and "motion_graphics" in body:
            motion_graphics = body.get("motion_graphics")
        thumbnail_session_id = body.get("thumbnail_session_id")
        captions = body.get("captions")
        caption_preset = body.get("caption_preset") or caption_preset
        curation_focus = body.get("curation_focus") or curation_focus
        language = body.get("language") or language
        upload_id = body.get("upload_id")
        req_llm_provider = body.get("llm_provider") or req_llm_provider
        req_llm_base_url = body.get("llm_base_url") or req_llm_base_url
        req_llm_model = body.get("llm_model") or req_llm_model
        req_llm_api_key = body.get("llm_api_key") or req_llm_api_key
        topic_focus = body.get("topic_focus") or topic_focus
        hypit_blueprint = body.get("hypit_blueprint") or hypit_blueprint

    is_docker = os.path.exists("/.dockerenv") or bool(os.environ.get("RUNNING_IN_DOCKER"))
    if is_docker and req_llm_base_url:
        for local_host in ("localhost", "127.0.0.1"):
            if f"://{local_host}" in req_llm_base_url:
                req_llm_base_url = req_llm_base_url.replace(f"://{local_host}", "://host.docker.internal")

    has_custom_llm = bool(req_llm_base_url and req_llm_base_url.strip())
    if not api_key and not has_custom_llm and not (llm_backend.active() and not BILLING_ENABLED):
        raise gemini_missing_error()

    if output_format not in ("vertical", "horizontal", "square"):
        output_format = "auto"

    if isinstance(layouts, str):
        layouts = [p for p in layouts.split(",") if p.strip()]
    elif not isinstance(layouts, list):
        layouts = []

    thumb_session = None
    if thumbnail_session_id and not url and not file:
        thumb_session = thumbnail_sessions.get(thumbnail_session_id)
        if not thumb_session:
            raise HTTPException(status_code=404, detail="Thumbnail session not found or expired")
        await _resolve_guard(request, job_guard)(thumb_session)
        src = thumb_session.get("video_path")
        if not src or not os.path.exists(src):
            raise HTTPException(status_code=404, detail="Source video for this session is no longer on disk")

    upload_slot = None
    if upload_id and not url and not file and not thumb_session:
        upload_slot = _take_pending_upload(upload_id, await _owner_id(request))

    if not url and not file and not thumb_session and not upload_slot:
        raise HTTPException(status_code=400, detail="Must provide URL, File or upload_id")

    if webhook_url:
        from services.security_utils import assert_public_url, UnsafeURLError
        try:
            await asyncio.get_event_loop().run_in_executor(
                None, assert_public_url, webhook_url)
        except UnsafeURLError as e:
            raise HTTPException(status_code=400, detail=f"Invalid webhook_url: {e}")

    if not ack_flag:
        raise HTTPException(status_code=400, detail="You must confirm you own the content or have rights to process it.")

    if url and DISABLE_YOUTUBE_URL:
        raise HTTPException(status_code=403, detail="YouTube URL ingest is disabled on this deployment. Please upload a file you own.")

    if url and (QUALITY_GATE_MIN_HEIGHT > 0 or MIN_SOURCE_SECONDS > 0):
        probe = await _probe_youtube_quality(url)
        source_duration = int(probe.get("duration") or 0)
        if MIN_SOURCE_SECONDS > 0 and 0 < source_duration < MIN_SOURCE_SECONDS:
            _reject_short_source(source_duration)
        max_height = int(probe.get("max_height") or 0)
        if not force_low and QUALITY_GATE_MIN_HEIGHT > 0 \
                and 0 < max_height < QUALITY_GATE_MIN_HEIGHT:
            print(f"⚠️ Quality gate: only {max_height}p available for {url} — asking user first.")
            return JSONResponse({
                "needs_confirmation": True,
                "quality_check": {
                    "max_height": max_height,
                    "min_height": QUALITY_GATE_MIN_HEIGHT,
                    "cookies_invalid": bool(probe.get("cookies_invalid")),
                },
            })

    client_ip = request.client.host if request.client else "unknown"
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        client_ip = fwd.split(",")[0].strip()
    user_agent = request.headers.get("user-agent", "")
    attestation = {
        "acknowledged": True,
        "ip": client_ip,
        "user_agent": user_agent,
        "timestamp": time.time(),
        "source": ("thumbnail_session" if thumb_session else "upload_id" if upload_slot
                   else "url" if url else "file"),
    }

    job_id = str(uuid.uuid4())
    job_output_dir = os.path.join(OUTPUT_DIR, job_id)
    os.makedirs(job_output_dir, exist_ok=True)

    cmd = [sys.executable, "-u", "main.py"]
    env = os.environ.copy()
    env["PYTHONUNBUFFERED"] = "1"
    if not paid_allowed:
        env.pop("PROXY_URL", None)

    if not env.get("BGUTIL_BASE_URL"):
        env.pop("BGUTIL_SCRIPT_PATH", None)

    if req_llm_base_url:
        env["LLM_PROVIDER"] = (req_llm_provider or "openai").strip().lower()
        env["LLM_BASE_URL"] = req_llm_base_url.strip().rstrip("/")
        if req_llm_model:
            env["LLM_MODEL"] = req_llm_model.strip()
        if req_llm_api_key and not is_masked_key(req_llm_api_key):
            env["LLM_API_KEY"] = req_llm_api_key.strip()
        elif AUTH_ENABLED:
            try:
                from cloud import persistence
                from cloud.user_routes import require_auth
                _user = await require_auth(request)
                if _user:
                    _krec = await persistence.get_user_byok_key_plain(_user.id, (req_llm_provider or "custom").lower())
                    if not _krec:
                        _krec = await persistence.get_user_byok_key_plain(_user.id, "openai")
                    if _krec and _krec.get("api_key"):
                        env["LLM_API_KEY"] = _krec["api_key"]
            except Exception:
                pass
        print(f"[custom-llm] job={job_id} provider={env['LLM_PROVIDER']} url={env['LLM_BASE_URL']} model={env.get('LLM_MODEL', 'default')}")

    if api_key:
        env["GEMINI_API_KEY"] = api_key
    elif not req_llm_base_url and not llm_backend.active():
        env.pop("GEMINI_API_KEY", None)
    env.setdefault("PYTHONIOENCODING", "utf-8")

    req_layouts = []
    if layouts:
        req_layouts.append(layouts)
    if layout and layout not in req_layouts:
        req_layouts.append(layout)
    chosen = layout_env(req_layouts if req_layouts else None, side_punch=side_punch)
    env.update(chosen)
    if chosen:
        print(f"[layouts] job={job_id} enabled={sorted(chosen)}")

    if str(auto_hook).lower() in ("1", "true", "yes"):
        env["AUTO_HOOK"] = "1"
        from engine.hooks import HOOK_STYLES
        if auto_hook_style in HOOK_STYLES:
            env["AUTO_HOOK_STYLE"] = auto_hook_style
        print(f"[auto-hook] job={job_id} style={env.get('AUTO_HOOK_STYLE', 'classic')}")

    def _gen_control(raw, name, lo, hi, integer=False):
        if raw in (None, ""):
            return None
        try:
            val = float(raw)
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail=f"{name} must be a number")
        if integer and val != int(val):
            raise HTTPException(status_code=400, detail=f"{name} must be an integer")
        if not (lo <= val <= hi):
            raise HTTPException(status_code=400,
                                detail=f"{name} must be between {lo:g} and {hi:g}")
        return int(val) if integer else val

    n_clips = _gen_control(target_clips, "target_clips", 1, 15, integer=True)
    min_secs = _gen_control(clip_min_seconds, "clip_min_seconds", 5, 175)
    max_secs = _gen_control(clip_max_seconds, "clip_max_seconds", 10, 180)
    if min_secs is not None and max_secs is not None and max_secs < min_secs + 5:
        raise HTTPException(status_code=400,
                            detail="clip_max_seconds must be at least 5s above clip_min_seconds")
    if n_clips is not None:
        env["CLIP_TARGET_MIN"] = env["CLIP_TARGET_MAX"] = str(n_clips)
    if min_secs is not None:
        env["CLIP_MIN_SECONDS"] = str(min_secs)
    if max_secs is not None:
        env["CLIP_MAX_SECONDS"] = str(max_secs)
    if n_clips is not None or min_secs is not None or max_secs is not None:
        print(f"[gen-controls] job={job_id} clips={n_clips} band={min_secs}-{max_secs}")

    if captions is not None and str(captions).lower() in ("0", "false", "no"):
        env["AUTO_CAPTIONS"] = "0"
        print(f"[captions] job={job_id} auto-captions off")

    if caption_preset and str(caption_preset).strip():
        env["CAPTION_PRESET"] = str(caption_preset).strip().lower()
        print(f"[caption-preset] job={job_id} preset={env['CAPTION_PRESET']}")

    if motion_graphics is not None:
        enabled = str(motion_graphics).strip().lower() in ("1", "true", "yes")
        env["MOTION_GRAPHICS"] = "1" if enabled else "0"
        print(f"[motion-graphics] job={job_id} motion graphics {'on' if enabled else 'off'}")

    if curation_focus and str(curation_focus).strip():
        env["CURATION_FOCUS"] = str(curation_focus).strip().lower()
        print(f"[curation-focus] job={job_id} focus={env['CURATION_FOCUS']}")

    if topic_focus and str(topic_focus).strip():
        env["TOPIC_FOCUS"] = str(topic_focus).strip()
        print(f"[topic-focus] job={job_id} focus={env['TOPIC_FOCUS']}")

    if hypit_blueprint and (not isinstance(hypit_blueprint, str) or hypit_blueprint.strip()):
        blueprint_file = os.path.join(job_output_dir, "hypit_blueprint.json")
        try:
            if isinstance(hypit_blueprint, str):
                try:
                    parsed_bp = json.loads(hypit_blueprint)
                except Exception:
                    parsed_bp = None
            else:
                parsed_bp = dict(hypit_blueprint)
            if isinstance(parsed_bp, dict):
                parsed_bp.pop("caption", None)
                content_to_write = json.dumps(parsed_bp, ensure_ascii=False, indent=2)
            else:
                content_to_write = str(hypit_blueprint)
            with open(blueprint_file, "w", encoding="utf-8") as f:
                f.write(content_to_write)
            env["HYPIT_BLUEPRINT"] = blueprint_file
            print(f"[hypit-blueprint] job={job_id} attached blueprint file (subtitles decoupled)", flush=True)
        except Exception as e:
            print(f"[hypit-blueprint] job={job_id} failed to write blueprint: {e}", flush=True)

    if language and str(language).strip() and str(language).strip().lower() not in ("auto", "bilingual"):
        env["WHISPER_LANGUAGE"] = str(language).strip().lower()
        print(f"[asr-lang] job={job_id} language={env['WHISPER_LANGUAGE']}")

    input_path = None
    if url:
        cmd.extend(["-u", url, "--keep-original"])
    elif thumb_session:
        src = thumb_session["video_path"]
        src_duration = _media_duration_seconds(src)
        if MIN_SOURCE_SECONDS > 0 and 0 < src_duration < MIN_SOURCE_SECONDS:
            shutil.rmtree(job_output_dir, ignore_errors=True)
            _reject_short_source(src_duration)
        input_path = os.path.join(UPLOAD_DIR, f"{job_id}_{os.path.basename(src)}")
        try:
            os.link(src, input_path)
        except OSError:
            shutil.copyfile(src, input_path)
        cmd.extend(["-i", input_path])
        if thumb_session.get("transcript_ready") and (thumb_session.get("transcript") or {}).get("segments"):
            transcript_path = os.path.join(job_output_dir, "source_transcript.json")
            with open(transcript_path, "w") as f:
                json.dump(thumb_session["transcript"], f)
            cmd.extend(["--transcript", transcript_path])
    elif upload_slot:
        src = upload_slot["path"]
        src_duration = _media_duration_seconds(src)
        if MIN_SOURCE_SECONDS > 0 and 0 < src_duration < MIN_SOURCE_SECONDS:
            shutil.rmtree(job_output_dir, ignore_errors=True)
            _reject_short_source(src_duration)
        input_path = os.path.join(UPLOAD_DIR, f"{job_id}_{upload_slot['filename']}")
        os.replace(src, input_path)
        pending_uploads.pop(upload_id, None)
        cmd.extend(["-i", input_path])
    else:
        safe_name = os.path.basename(file.filename or "upload") or "upload"
        input_path = os.path.join(UPLOAD_DIR, f"{job_id}_{safe_name}")

        size = 0
        limit_bytes = MAX_FILE_SIZE_MB * 1024 * 1024

        with open(input_path, "wb") as buffer:
            while content := await file.read(1024 * 1024):
                size += len(content)
                if size > limit_bytes:
                    os.remove(input_path)
                    shutil.rmtree(job_output_dir)
                    raise HTTPException(status_code=413, detail=f"File too large. Max size {MAX_FILE_SIZE_MB}MB")
                buffer.write(content)

        upload_duration = _media_duration_seconds(input_path)
        if MIN_SOURCE_SECONDS > 0 and 0 < upload_duration < MIN_SOURCE_SECONDS:
            os.remove(input_path)
            shutil.rmtree(job_output_dir, ignore_errors=True)
            _reject_short_source(upload_duration)

        cmd.extend(["-i", input_path])

    cmd.extend(["-o", job_output_dir])
    if output_format and output_format != "auto":
        cmd.extend(["--format", output_format])

    print(f"[attestation] job={job_id} ip={attestation['ip']} source={attestation['source']} ack=true")

    user_id, priority, reservation_id, user_plan = await reserve_process_minutes(request, url, input_path, job_id)
    if user_plan == "free":
        env["WATERMARK"] = "1"

    api_base = os.environ.get("PUBLIC_API_URL", "").rstrip("/") or str(request.base_url).rstrip("/")

    jobs[job_id] = {
        'status': 'queued',
        'logs': [f"Job {job_id} queued."],
        'cmd': cmd,
        'env': env,
        'output_dir': job_output_dir,
        'created_at': datetime.now(timezone.utc).isoformat(),
        'attestation': attestation,
        'user_id': user_id,
        'reservation_id': reservation_id,
        'watermark': env.get("WATERMARK") == "1",
        'webhook_url': webhook_url,
        'webhook_secret': webhook_secret,
        'base_url': api_base,
    }

    if AUTH_ENABLED:
        try:
            from cloud import persistence
            import uuid as _uuid_mod
            u_uuid = _uuid_mod.UUID(str(user_id)) if user_id else None
            await persistence.create_job(
                job_id=job_id,
                user_id=u_uuid,
                source_type="url" if url else "upload",
                source_url=url,
                options={
                    "layouts": layouts,
                    "target_clips": target_clips,
                    "clip_min_seconds": clip_min_seconds,
                    "clip_max_seconds": clip_max_seconds,
                    "auto_hook": auto_hook,
                    "captions": captions,
                    "caption_preset": caption_preset,
                    "motion_graphics": motion_graphics,
                },
                minio_bucket="shortscraft"
            )
            await persistence.append_job_log(job_id, f"Job {job_id} queued in PostgreSQL.")
        except Exception as _dbe:
            print(f"⚠️ Could not persist job {job_id} to DB: {_dbe}")

    if user_id is not None:
        try:
            os.makedirs(job_output_dir, exist_ok=True)
            with open(os.path.join(job_output_dir, ".owner"), "w") as f:
                f.write(str(user_id))
        except Exception as e:
            print(f"⚠️ Could not persist job owner for {job_id}: {e}")

    _write_resume_manifest(job_id, cmd, priority, user_id, reservation_id,
                           watermark=jobs[job_id]['watermark'],
                           webhook_url=webhook_url, webhook_secret=webhook_secret,
                           base_url=api_base)

    _enqueue_job(job_id, priority)

    return {"job_id": job_id, "status": "queued"}


def _job_view_from_disk(job_id):
    """What the disk says about a job this instance does not hold in memory."""
    job_path = os.path.join(OUTPUT_DIR, job_id)
    if not os.path.isdir(job_path):
        return None
    if glob.glob(os.path.join(job_path, "*_metadata.json")):
        _recover_jobs_from_disk()
        return jobs.get(job_id)
    m = _read_manifest(job_id)
    if m is None:
        return None
    alive = time.time() - float(m.get("heartbeat") or 0) < HEARTBEAT_STALE_AFTER
    owner = m.get("user_id")
    return {
        'status': 'processing' if alive else 'queued',
        'logs': ["♻️ The server was updated; your video continues on the new instance."],
        'user_id': (int(owner) if isinstance(owner, str) and owner.isdigit() else owner),
        'result': None,
    }


def _presented_status(job_id, job):
    """A job we hold as 'queued' while draining is really the next instance's."""
    if job.get('status') == 'queued' and _draining:
        m = _read_manifest(job_id)
        if m and _manifest_busy_elsewhere(m):
            return 'processing'
    return job['status']


@router.get("/api/jobs/active")
async def get_active_jobs(request: Request):
    """Return currently processing and queued jobs owned by the caller."""
    owner = await _owner_id(request)
    active_list = []

    for jid, job in list(jobs.items()):
        st = _presented_status(jid, job)
        if st not in ("processing", "queued"):
            continue
        if AUTH_ENABLED and job.get("user_id") != owner:
            continue
        if not AUTH_ENABLED and owner is not None and job.get("user_id") not in (None, owner):
            continue

        # Derive clean human-readable source title
        title = ""
        if job.get("url"):
            title = str(job["url"])
        else:
            cmd = job.get("cmd") or []
            for idx_arg, tok in enumerate(cmd):
                if tok in ("-i", "--input") and idx_arg + 1 < len(cmd):
                    raw_base = os.path.basename(str(cmd[idx_arg + 1]))
                    prefix = f"{jid}_"
                    title = raw_base[len(prefix):] if raw_base.startswith(prefix) else raw_base
                    break
        if not title:
            title = f"Video job {jid[:8]}"

        vis_logs = _visible_logs(job.get("logs") or [])
        last_log = ""
        clips_ready = 0
        total_clips = None
        for ln in vis_logs:
            s = str(ln or "").strip()
            if s.startswith("CLIP_READY "):
                clips_ready += 1
            if total_clips is None:
                m_found = re.search(r"Found\s+(\d+)\s+clip", s, re.IGNORECASE)
                if m_found:
                    total_clips = int(m_found.group(1))
        for ln in reversed(vis_logs):
            cleaned = str(ln or "").split("\r")[-1].strip()
            if cleaned and not cleaned.startswith("TRACKING ") and not cleaned.startswith("CLIP_READY "):
                last_log = cleaned[:140]
                break

        job_output_dir = job.get("output_dir") or os.path.join(OUTPUT_DIR, jid)
        try:
            clip_progress = _detect_clip_progress(job_output_dir)
        except Exception:
            clip_progress = {"total": 0, "cut_done": [], "remotion_done": []}
        remotion_done = len(clip_progress.get("remotion_done") or [])
        clips_ready = max(clips_ready, remotion_done)
        if clip_progress.get("total"):
            total_clips = clip_progress["total"]

        active_list.append({
            "job_id": jid,
            "status": st,
            "title": title,
            "log_count": len(vis_logs),
            "last_log": last_log,
            "clips_ready": clips_ready,
            "total_clips": total_clips,
            "clip_progress": clip_progress,
            "created_at": job.get("created_at"),
        })

    # Show actively running jobs first, then queued jobs
    active_list.sort(key=lambda item: (0 if item["status"] == "processing" else 1, item["job_id"]))
    running_count = sum(1 for item in active_list if item["status"] == "processing")
    queued_count = sum(1 for item in active_list if item["status"] == "queued")
    return {
        "jobs": active_list,
        "running": running_count,
        "queued": queued_count,
    }


VALID_RERUN_PHASES = ("transcribe", "analysis", "clips", "remotion")


def _resolve_job_source(job_id: str, job_output_dir: str, job: Optional[dict] = None):
    """Return ``(source_video_path, source_url)`` for a job if available."""
    job = job or {}
    source_video = None
    source_url = job.get("url") or None

    cmd = job.get("cmd") or []
    for idx, tok in enumerate(cmd):
        if tok in ("-i", "--input") and idx + 1 < len(cmd):
            cand = str(cmd[idx + 1])
            if os.path.isfile(cand):
                source_video = cand
        elif tok in ("-u", "--url") and idx + 1 < len(cmd):
            if not source_url:
                source_url = str(cmd[idx + 1])

    if not source_video and job_output_dir and os.path.isdir(job_output_dir):
        meta_files = sorted(
            glob.glob(os.path.join(job_output_dir, "*_metadata.json")),
            key=os.path.getmtime,
            reverse=True,
        )
        for mf in meta_files:
            try:
                with open(mf, 'r', encoding='utf-8') as f:
                    meta = json.load(f)
                sv_name = meta.get("source_video")
                if sv_name:
                    base = os.path.basename(str(sv_name))
                    for cand in (
                        os.path.join(job_output_dir, base),
                        os.path.join(UPLOAD_DIR, base),
                        os.path.join(UPLOAD_DIR, f"{job_id}_{base}"),
                    ):
                        if os.path.isfile(cand) and os.path.getsize(cand) > 0:
                            source_video = cand
                            break
                if source_video:
                    break
            except Exception:
                continue

    if not source_video:
        located = _locate_source(job_id)
        if located and os.path.isfile(located):
            source_video = located

    if not source_video and job_output_dir and os.path.isdir(job_output_dir):
        try:
            for fname in os.listdir(job_output_dir):
                if not fname.endswith('.mp4'):
                    continue
                if fname.startswith(('clip_', 'raw_clip_', 'subtitled_', 'hook_', 'hooked_', 'temp_', 'thumb_', 'recut_', 'edited_')):
                    continue
                if re.search(r'_clip_\d+\.mp4$', fname, re.IGNORECASE):
                    continue
                if re.search(r'\.f\d+\.mp4$', fname, re.IGNORECASE) or fname.endswith(('.part', '.temp.mp4')):
                    continue
                cand = os.path.join(job_output_dir, fname)
                if os.path.isfile(cand) and os.path.getsize(cand) > 0:
                    source_video = cand
                    break
        except OSError:
            pass

    return source_video, source_url


def _detect_available_phases(job_id: str, job_output_dir: str, job: dict) -> dict:
    """Inspect checkpoint artifacts on disk to determine which phases can be re-run."""
    source_video, source_url = _resolve_job_source(job_id, job_output_dir, job)
    has_source = bool(source_video or source_url)

    has_transcript = False
    has_shorts = False
    has_cut_clips = False

    if job_output_dir and os.path.isdir(job_output_dir):
        # 1. Transcript checkpoint artifacts
        ckpt_path = os.path.join(job_output_dir, ".transcript_checkpoint.json")
        if os.path.isfile(ckpt_path) and os.path.getsize(ckpt_path) > 0:
            try:
                with open(ckpt_path, 'r', encoding='utf-8') as f:
                    payload = json.load(f)
                if ((payload.get("transcript") or {}).get("segments")):
                    has_transcript = True
            except Exception:
                pass

        if not has_transcript:
            for tx_name in ("agent_transcript_ready.json", "source_transcript.json"):
                tx_path = os.path.join(job_output_dir, tx_name)
                if os.path.isfile(tx_path) and os.path.getsize(tx_path) > 0:
                    try:
                        with open(tx_path, 'r', encoding='utf-8') as f:
                            tx_data = json.load(f)
                        if isinstance(tx_data, dict) and tx_data.get("segments"):
                            has_transcript = True
                            break
                    except Exception:
                        pass

        # 2. Metadata / curated shorts artifacts
        meta_files = sorted(
            glob.glob(os.path.join(job_output_dir, "*_metadata.json")),
            key=os.path.getmtime,
            reverse=True,
        )
        for mf in meta_files:
            if os.path.getsize(mf) <= 0:
                continue
            try:
                with open(mf, 'r', encoding='utf-8') as f:
                    meta = json.load(f)
                if isinstance(meta, dict):
                    if not has_transcript and isinstance(meta.get("transcript"), dict) and meta["transcript"].get("segments"):
                        has_transcript = True
                    if isinstance(meta.get("shorts"), list) and len(meta["shorts"]) > 0:
                        has_shorts = True
            except Exception:
                continue

        if not has_shorts:
            override_path = os.path.join(job_output_dir, "agent_clips_override.json")
            if os.path.isfile(override_path) and os.path.getsize(override_path) > 0:
                try:
                    with open(override_path, 'r', encoding='utf-8') as f:
                        ov = json.load(f)
                    if isinstance(ov, dict) and isinstance(ov.get("shorts"), list) and len(ov["shorts"]) > 0:
                        has_shorts = True
                except Exception:
                    pass

        # 3. Cut / raw reframed clips on disk
        for raw_p in glob.glob(os.path.join(job_output_dir, "raw_clip_*.mp4")):
            if os.path.isfile(raw_p) and os.path.getsize(raw_p) > 0:
                has_cut_clips = True
                break

        if not has_cut_clips:
            for clip_p in glob.glob(os.path.join(job_output_dir, "*_clip_*.mp4")):
                bn = os.path.basename(clip_p)
                if bn.startswith(("temp_", "subtitled_", "hooked_", "hook_", "recut_")):
                    continue
                if os.path.isfile(clip_p) and os.path.getsize(clip_p) > 0:
                    has_cut_clips = True
                    break

    return {
        "transcribe": has_source,
        "analysis": has_source and has_transcript,
        "clips": has_source and has_shorts,
        "remotion": has_shorts and has_cut_clips,
    }


def _detect_clip_progress(job_output_dir: str) -> dict:
    """Return 1-based per-clip completion lists for Phase 1 (cut) and Phase 2 (remotion)."""
    total = 0
    cut_done = set()
    remotion_done = set()

    if job_output_dir and os.path.isdir(job_output_dir):
        meta_files = sorted(
            glob.glob(os.path.join(job_output_dir, "*_metadata.json")),
            key=os.path.getmtime,
            reverse=True,
        )
        for mf in meta_files:
            try:
                with open(mf, 'r', encoding='utf-8') as f:
                    meta = json.load(f)
                if isinstance(meta, dict) and isinstance(meta.get("shorts"), list) and len(meta["shorts"]) > 0:
                    total = len(meta["shorts"])
                    break
            except Exception:
                continue

        if total == 0:
            ov_path = os.path.join(job_output_dir, "agent_clips_override.json")
            if os.path.isfile(ov_path):
                try:
                    with open(ov_path, 'r', encoding='utf-8') as f:
                        ov = json.load(f)
                    if isinstance(ov, dict) and isinstance(ov.get("shorts"), list):
                        total = len(ov["shorts"])
                except Exception:
                    pass

        for p in glob.glob(os.path.join(job_output_dir, "*.mp4")):
            if not os.path.isfile(p) or os.path.getsize(p) <= 0:
                continue
            bn = os.path.basename(p)
            m_raw = re.match(r"^raw_clip_(\d+)\.mp4$", bn)
            if m_raw:
                cut_done.add(int(m_raw.group(1)))
                continue
            m_sub = re.match(r"^subtitled_.*_clip_(\d+)\.mp4$", bn)
            if m_sub:
                remotion_done.add(int(m_sub.group(1)))
                continue
            if not bn.startswith(("temp_", "subtitled_", "hooked_", "hook_", "recut_", "raw_clip_")):
                m_cut = re.search(r"_clip_(\d+)\.mp4$", bn)
                if m_cut:
                    cut_done.add(int(m_cut.group(1)))

    if total == 0 and (cut_done or remotion_done):
        total = max(max(cut_done or {0}), max(remotion_done or {0}))

    return {
        "total": total,
        "cut_done": sorted(c for c in cut_done if total == 0 or c <= total),
        "remotion_done": sorted(c for c in remotion_done if total == 0 or c <= total),
    }


def _extract_job_settings(job: Optional[dict]) -> dict:
    """Return the active pipeline settings stored on the job's env so UI rerun bubbles reflect original setup."""
    env = (job or {}).get("env") or {}
    out: dict = {}
    if env.get("CAPTION_PRESET"):
        out["caption_preset"] = str(env["CAPTION_PRESET"]).strip().lower()
    if "AUTO_HOOK" in env:
        out["auto_hook"] = str(env["AUTO_HOOK"]).strip().lower() in ("1", "true", "yes")
    if "MOTION_GRAPHICS" in env:
        out["motion_graphics"] = str(env["MOTION_GRAPHICS"]).strip().lower() in ("1", "true", "yes")
    if env.get("AUTO_HOOK_STYLE"):
        out["auto_hook_style"] = str(env["AUTO_HOOK_STYLE"]).strip()
    if env.get("WHISPER_LANGUAGE"):
        out["language"] = str(env["WHISPER_LANGUAGE"]).strip().lower()
    if env.get("TARGET_CLIPS"):
        try:
            out["target_clips"] = int(env["TARGET_CLIPS"])
        except (TypeError, ValueError):
            pass
    if env.get("CURATION_FOCUS"):
        out["curation_focus"] = str(env["CURATION_FOCUS"]).strip().lower()
    if "SIDE_PUNCH" in env:
        out["side_punch"] = str(env["SIDE_PUNCH"]).strip().lower() in ("1", "true", "yes")
    return out


@router.get("/api/status/{job_id}")
async def get_status(
    job_id: str,
    request: Request,
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    job = jobs.get(job_id)
    if job is None:
        job = _job_view_from_disk(job_id)
    if job is None and AUTH_ENABLED:
        try:
            from cloud import persistence
            db_record = await persistence.get_job_record(job_id)
            if db_record:
                job = {
                    'status': db_record['status'],
                    'logs': db_record['logs'],
                    'result': db_record['result'],
                    'user_id': None,
                }
        except Exception:
            pass
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found")

    await _resolve_guard(request, job_guard)(job)
    job_output_dir = job.get('output_dir') or os.path.join(OUTPUT_DIR, job_id)
    return {
        "status": _presented_status(job_id, job),
        "logs": _visible_logs(job['logs']),
        "result": job.get('result'),
        "available_phases": _detect_available_phases(job_id, job_output_dir, job),
        "clip_progress": _detect_clip_progress(job_output_dir),
        "job_settings": _extract_job_settings(job),
    }


@router.post("/api/jobs/{job_id}/rerun")
async def rerun_job_from_phase(
    job_id: str,
    request: Request,
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    """Re-run a finished or failed job starting from a specific pipeline phase."""
    job = jobs.get(job_id)
    if job is None:
        job = _job_view_from_disk(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found")

    await _resolve_guard(request, job_guard)(job)

    current_status = _presented_status(job_id, job)
    if current_status in ("queued", "processing"):
        raise HTTPException(
            status_code=409,
            detail=f"Job {job_id} is currently {current_status}. Wait or cancel before re-running.",
        )

    try:
        body = await request.json()
    except Exception:
        body = {}
    if not isinstance(body, dict):
        body = {}

    from_phase = str(body.get("from_phase") or "").strip().lower()
    if from_phase not in VALID_RERUN_PHASES:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid from_phase '{from_phase}'. Must be one of: {', '.join(VALID_RERUN_PHASES)}.",
        )

    job_output_dir = job.get("output_dir") or os.path.join(OUTPUT_DIR, job_id)
    available_phases = _detect_available_phases(job_id, job_output_dir, job)
    if not available_phases.get(from_phase):
        raise HTTPException(
            status_code=400,
            detail=f"Cannot re-run from phase '{from_phase}': required checkpoint artifact is missing on disk.",
        )

    source_video, source_url = _resolve_job_source(job_id, job_output_dir, job)
    cmd = [sys.executable, "-u", "main.py"]
    if source_video:
        cmd.extend(["-i", source_video])
    elif source_url:
        cmd.extend(["-u", source_url, "--keep-original"])
    elif from_phase != "remotion":
        raise HTTPException(status_code=400, detail="Source video not found on disk.")

    cmd.extend(["-o", job_output_dir, "--from-phase", from_phase])

    raw_start_clip = body.get("start_clip")
    if raw_start_clip is not None and str(raw_start_clip).strip() != "":
        try:
            sc_val = max(1, int(raw_start_clip))
            if sc_val > 1:
                cmd.extend(["--start-clip", str(sc_val)])
        except (TypeError, ValueError):
            pass

    raw_skip_existing = body.get("skip_existing")
    if raw_skip_existing is not None:
        skip_flag = (
            raw_skip_existing
            if isinstance(raw_skip_existing, bool)
            else str(raw_skip_existing).strip().lower() in ("1", "true", "yes")
        )
        if skip_flag:
            cmd.append("--skip-existing-clips")

    # Preserve --format from previous cmd or metadata if set
    prev_cmd = job.get("cmd") or []
    prev_format = None
    for idx, tok in enumerate(prev_cmd):
        if tok == "--format" and idx + 1 < len(prev_cmd):
            prev_format = str(prev_cmd[idx + 1])
            break
    if not prev_format and os.path.isdir(job_output_dir):
        meta_files = sorted(glob.glob(os.path.join(job_output_dir, "*_metadata.json")), key=os.path.getmtime, reverse=True)
        if meta_files:
            try:
                with open(meta_files[0], 'r', encoding='utf-8') as f:
                    prev_format = json.load(f).get("output_format")
            except Exception:
                pass
    if prev_format in ("vertical", "horizontal", "square"):
        cmd.extend(["--format", prev_format])

    env = dict(job.get("env") or os.environ.copy())
    env["PYTHONUNBUFFERED"] = "1"
    env.setdefault("PYTHONIOENCODING", "utf-8")

    # Apply optional overrides
    def _opt_num(raw, name, lo, hi, integer=False):
        if raw in (None, ""):
            return None
        try:
            val = float(raw)
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail=f"{name} must be a number")
        if integer and val != int(val):
            raise HTTPException(status_code=400, detail=f"{name} must be an integer")
        if not (lo <= val <= hi):
            raise HTTPException(status_code=400, detail=f"{name} must be between {lo:g} and {hi:g}")
        return int(val) if integer else val

    language = body.get("language")
    if language is not None:
        lang_s = str(language).strip().lower()
        if lang_s in ("", "auto", "bilingual"):
            env.pop("WHISPER_LANGUAGE", None)
        else:
            env["WHISPER_LANGUAGE"] = lang_s

    n_clips = _opt_num(body.get("target_clips"), "target_clips", 1, 15, integer=True)
    min_secs = _opt_num(body.get("clip_min_seconds"), "clip_min_seconds", 5, 175)
    max_secs = _opt_num(body.get("clip_max_seconds"), "clip_max_seconds", 10, 180)
    if min_secs is not None and max_secs is not None and max_secs < min_secs + 5:
        raise HTTPException(status_code=400, detail="clip_max_seconds must be at least 5s above clip_min_seconds")
    if n_clips is not None:
        env["TARGET_CLIPS"] = env["CLIP_TARGET_MIN"] = env["CLIP_TARGET_MAX"] = str(n_clips)
    if min_secs is not None:
        env["CLIP_MIN_SECONDS"] = str(min_secs)
    if max_secs is not None:
        env["CLIP_MAX_SECONDS"] = str(max_secs)

    curation_focus = body.get("curation_focus")
    if curation_focus is not None:
        cf = str(curation_focus).strip().lower()
        if cf:
            env["CURATION_FOCUS"] = cf
        else:
            env.pop("CURATION_FOCUS", None)

    topic_focus = body.get("topic_focus")
    if topic_focus is not None:
        tf = str(topic_focus).strip()
        if tf:
            env["TOPIC_FOCUS"] = tf
        else:
            env.pop("TOPIC_FOCUS", None)

    if "layouts" in body or "side_punch" in body:
        for _k in set(LAYOUT_ENV.values()) | {"AUTO_LAYOUT", "SPEAKER_SIGNAL"}:
            env.pop(_k, None)
        chosen = layout_env(body.get("layouts"), side_punch=body.get("side_punch"))
        env.update(chosen)

    caption_preset = body.get("caption_preset")
    if caption_preset is not None and str(caption_preset).strip():
        env["CAPTION_PRESET"] = str(caption_preset).strip().lower()

    if "auto_hook" in body and body.get("auto_hook") is not None:
        is_hook = str(body.get("auto_hook")).strip().lower() in ("1", "true", "yes") if not isinstance(body.get("auto_hook"), bool) else body.get("auto_hook")
        env["AUTO_HOOK"] = "1" if is_hook else "0"

    if "motion_graphics" in body and body.get("motion_graphics") is not None:
        raw_motion = body.get("motion_graphics")
        is_motion = raw_motion if isinstance(raw_motion, bool) else str(raw_motion).strip().lower() in ("1", "true", "yes")
        env["MOTION_GRAPHICS"] = "1" if is_motion else "0"

    auto_hook_style = body.get("auto_hook_style")
    if auto_hook_style is not None and str(auto_hook_style).strip():
        ahs = str(auto_hook_style).strip()
        try:
            from engine.hooks import HOOK_STYLES
            if ahs in HOOK_STYLES:
                env["AUTO_HOOK_STYLE"] = ahs
        except ImportError:
            env["AUTO_HOOK_STYLE"] = ahs

    # Ensure job record is stored in memory and reset for queue execution
    jobs[job_id] = job
    job["status"] = "queued"
    job["logs"] = [f"♻️ Re-running job {job_id} from phase: {from_phase}..."]
    job["cmd"] = cmd
    job["env"] = env
    job["output_dir"] = job_output_dir
    job["from_phase"] = from_phase
    job.pop("error", None)
    job.pop("ready_files", None)
    job["result"] = None

    priority = int(job.get("priority", 2))
    _enqueue_job(job_id, priority)

    return {
        "job_id": job_id,
        "status": "queued",
        "from_phase": from_phase,
        "available_phases": available_phases,
        "clip_progress": _detect_clip_progress(job_output_dir),
        "job_settings": _extract_job_settings(job),
    }


@router.get("/api/status/{job_id}/tracking")
async def get_tracking_status(
    job_id: str,
    request: Request,
    after: int = 0,
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    """Return detector/crop samples newer than ``after`` for synced playback."""
    job = jobs.get(job_id)
    if job is None:
        job = _job_view_from_disk(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found")

    await _resolve_guard(request, job_guard)(job)
    try:
        after = max(0, int(after))
    except (TypeError, ValueError):
        after = 0
    samples = [
        sample for sample in job.get('tracking_timeline', [])
        if sample.get('sequence', 0) > after
    ][:500]
    return {"tracking": job.get('tracking'), "samples": samples}


def _kill_process_tree(proc: subprocess.Popen, timeout: float = 3.0):
    """Reliably terminate a subprocess and all of its descendants across Windows and Linux."""
    if not proc or proc.poll() is not None:
        return
    pid = proc.pid
    try:
        import psutil
        parent = psutil.Process(pid)
        children = parent.children(recursive=True)
        for child in children:
            try:
                child.terminate()
            except (psutil.NoSuchProcess, psutil.AccessDenied):
                pass
        try:
            parent.terminate()
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            pass

        gone, alive = psutil.wait_procs(children + [parent], timeout=timeout)
        for p in alive:
            try:
                p.kill()
            except (psutil.NoSuchProcess, psutil.AccessDenied):
                pass
        return
    except Exception as e:
        print(f"[_kill_process_tree] psutil cleanup failed/unavailable ({e}), falling back to OS-native: pid={pid}")

    if sys.platform == "win32":
        try:
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(pid)],
                           capture_output=True, timeout=timeout)
        except Exception as ex:
            print(f"[_kill_process_tree] taskkill failed: {ex}")
            try:
                proc.kill()
            except Exception:
                pass
    else:
        try:
            proc.terminate()
            proc.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            proc.kill()


@router.post("/api/job/{job_id}/cancel")
@router.post("/api/cancel/{job_id}")
async def cancel_job(
    job_id: str,
    request: Request,
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    job = jobs.get(job_id)
    if not job:
        return {"status": "not_found", "job_id": job_id}

    await _resolve_guard(request, job_guard)(job)

    proc = job.get('process')
    if proc and proc.poll() is None:
        try:
            print(f"[cancel_job] Terminating worker process tree for job {job_id} (pid={proc.pid})")
            _kill_process_tree(proc)
        except Exception as e:
            raise HTTPException(status_code=500, detail="Worker could not be stopped. Please retry.") from e

    job['status'] = 'failed'
    job['logs'].append("Job cancelled by user.")
    return {"status": "cancelled", "job_id": job_id}


def _locate_source(job_id: str):
    """Find a job's source video on disk, or None."""
    matches = [
        f for f in glob.glob(os.path.join(UPLOAD_DIR, f"{glob.escape(job_id)}_*"))
        if not os.path.basename(f).startswith("thumb_")
    ]
    if matches:
        return matches[0]
    try:
        meta_files = glob.glob(os.path.join(OUTPUT_DIR, job_id, "*_metadata.json"))
        if meta_files:
            with open(meta_files[0], 'r') as f:
                name = json.load(f).get('source_video')
            if name:
                candidate = os.path.join(OUTPUT_DIR, job_id, os.path.basename(name))
                if os.path.exists(candidate) and os.path.getsize(candidate) > 1024:
                    return candidate
        job_dir = os.path.join(OUTPUT_DIR, job_id)
        if os.path.isdir(job_dir):
            for f in os.listdir(job_dir):
                if f.endswith('.mp4') and not f.startswith(('clip_', 'raw_clip_', 'subtitled_', 'hook_', 'hooked_', 'temp_', 'thumb_', 'recut_', 'edited_')):
                    if re.search(r'_clip_\d+\.mp4$', f, re.IGNORECASE):
                        continue
                    if re.search(r'\.f\d+\.mp4$', f, re.IGNORECASE) or f.endswith(('.part', '.temp.mp4')):
                        continue
                    candidate = os.path.join(job_dir, f)
                    if os.path.isfile(candidate) and os.path.getsize(candidate) > 1024:
                        return candidate
    except Exception:
        pass
    return None


_preview_tracking_locks: Dict[str, asyncio.Lock] = {}
_preview_tracking_states: Dict[str, Dict[str, Any]] = {}


def _track_source_frame(source_path: str, source_time: float):
    """Run the production face detector/cameraman on one real source frame."""
    import cv2
    import main as m
    from pipeline.reframe_v2 import advance_preview_crop, delivery_size

    cap = cv2.VideoCapture(source_path)
    try:
        fps = float(cap.get(cv2.CAP_PROP_FPS) or 30.0)
        frame_count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        duration = frame_count / fps if frame_count > 0 else 0.0
        source_time = max(0.0, min(source_time, duration)) if duration else max(0.0, source_time)
        cap.set(cv2.CAP_PROP_POS_MSEC, source_time * 1000)
        ok, frame = cap.read()
        if not ok or frame is None:
            raise ValueError("Source frame is not available")
    finally:
        cap.release()

    orig_h, orig_w = frame.shape[:2]
    small_w = min(640, orig_w)
    small_h = max(2, round(orig_h * small_w / orig_w))
    analysis_frame = cv2.resize(frame, (small_w, small_h)) if small_w != orig_w else frame
    scale_x = orig_w / analysis_frame.shape[1]
    scale_y = orig_h / analysis_frame.shape[0]
    faces = m.detect_face_candidates(analysis_frame)
    for face in faces:
        x, y, width, height = face['box']
        face['box'] = [
            round(x * scale_x), round(y * scale_y),
            round(width * scale_x), round(height * scale_y),
        ]
        face['score'] = face['box'][2] * face['box'][3]

    state = _preview_tracking_states.get(source_path)
    previous_source_time = state['source_time'] if state else source_time
    elapsed = source_time - previous_source_time
    discontinuity = not state or elapsed < 0 or elapsed > 1.0
    if discontinuity:
        out_w, out_h = delivery_size(orig_w, orig_h, m.ASPECT_RATIO)
        state = {
            'tracker': m.SpeakerTracker(cooldown_frames=30),
            'cameraman': m.SmoothedCameraman(out_w, out_h, orig_w, orig_h,
                                             aspect_ratio=m.ASPECT_RATIO),
            'source_time': source_time,
        }
        _preview_tracking_states[source_path] = state

    frame_number = max(0, round(source_time * fps))
    target = state['tracker'].get_target(faces, frame_number, orig_w)
    crop = None
    if target:
        state['cameraman'].update_target(target)
        frame_steps = 1 if discontinuity else max(1, round(elapsed * fps))
        crop = advance_preview_crop(
            state['cameraman'], frame_steps, force_snap=discontinuity)
    state['source_time'] = source_time

    normalized_faces = []
    for index, face in enumerate(faces[:8]):
        x, y, width, height = face['box']
        normalized_faces.append({
            'id': int(face.get('track_id', index + 1)),
            'x': round(x / orig_w, 5),
            'y': round(y / orig_h, 5),
            'width': round(width / orig_w, 5),
            'height': round(height / orig_h, 5),
            'active': bool(target and list(face['box']) == list(target)),
        })

    normalized_crop = None
    if crop:
        x1, y1, x2, y2 = crop
        normalized_crop = {
            'x': round(x1 / orig_w, 5),
            'y': round(y1 / orig_h, 5),
            'width': round((x2 - x1) / orig_w, 5),
            'height': round((y2 - y1) / orig_h, 5),
        }
    return {
        'clip_index': 0,
        'frame': frame_number,
        'source_time': round(source_time, 3),
        'strategy': 'TRACK' if target else 'GENERAL',
        'faces': normalized_faces,
        'crop': normalized_crop,
    }


@router.get("/api/status/{job_id}/tracking/frame")
async def get_source_frame_tracking(
    job_id: str,
    request: Request,
    time: float = 0.0,
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    """Analyze the source frame currently playing in Studio Clip."""
    job = jobs.get(job_id)
    if job is None:
        manifest = _read_manifest(job_id)
        if manifest is None:
            raise HTTPException(status_code=404, detail="Job not found")
        job = {'user_id': manifest.get('user_id')}
    await _resolve_guard(request, job_guard)(job)
    if not math.isfinite(time) or time < 0:
        raise HTTPException(status_code=400, detail="Invalid source time")
    source_path = _locate_source(job_id)
    if not source_path:
        raise HTTPException(status_code=409, detail="Source video is not ready")

    lock = _preview_tracking_locks.setdefault(job_id, asyncio.Lock())
    async with lock:
        try:
            tracking = await asyncio.to_thread(_track_source_frame, source_path, time)
        except ValueError as error:
            raise HTTPException(status_code=409, detail=str(error)) from error
    return {"tracking": tracking}


SOURCE_URL_TTL_SECONDS = int(os.environ.get("SOURCE_URL_TTL_SECONDS", "21600"))


def _source_signature(job_id: str, exp: int) -> str:
    """HMAC tying a job id to an expiry, keyed on the app's JWT secret."""
    secret = (_cloud_config.settings.jwt_secret if BILLING_ENABLED else "") or ""
    msg = f"{job_id}:{exp}".encode()
    return hmac.new(secret.encode(), msg, hashlib.sha256).hexdigest()[:32]


def _job_record(job_id: str):
    """The in-memory job record, or what the shared disk says about it."""
    return jobs.get(job_id) or _job_view_from_disk(job_id)


def _signed_source_url(job_id: str) -> str:
    """The URL to hand a `<video>` tag for this job's source."""
    if not BILLING_ENABLED:
        return f"/api/source/{job_id}"
    exp = int(time.time()) + SOURCE_URL_TTL_SECONDS
    return f"/api/source/{job_id}?exp={exp}&sig={_source_signature(job_id, exp)}"


@router.get("/api/source-url/{job_id}")
async def get_source_url(
    job_id: str,
    request: Request,
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    """Mint a short-lived signed URL for this job's source video."""
    record = _job_record(job_id)
    if record is None:
        if BILLING_ENABLED:
            raise HTTPException(status_code=404, detail="Source not found")
    else:
        await _resolve_guard(request, job_guard)(record)

    source_path = _locate_source(job_id)
    if not source_path:
        return {"url": None, "ready": False}

    return {"url": _signed_source_url(job_id), "ready": True}


@router.get("/api/source/{job_id}")
async def get_source_video(
    job_id: str,
    request: Request,
    exp: int = 0,
    sig: str = "",
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    """Stream a job's original source video for the live-analysis preview and
    the clip editor's source monitor."""
    signed = (
        BILLING_ENABLED and sig
        and exp > time.time()
        and hmac.compare_digest(sig, _source_signature(job_id, exp))
    )
    if not signed and BILLING_ENABLED:
        record = _job_record(job_id)
        if record is not None:
            await _resolve_guard(request, job_guard)(record)
    source_path = _locate_source(job_id)
    if not source_path:
        raise HTTPException(status_code=404, detail="Source not found")
    return FileResponse(source_path, media_type="video/mp4")


@router.get("/api/jobs/{job_id}/clips/{clip_index}/download")
async def download_single_clip(
    job_id: str,
    clip_index: int,
    request: Request,
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    """Stream one clip as an MP4 file attachment (Content-Disposition: attachment)."""
    await _ensure_job_files(job_id, request)
    if job_id in jobs:
        await _resolve_guard(request, job_guard)(jobs[job_id])

    output_dir = os.path.join(OUTPUT_DIR, job_id)
    target_json, data = _pick_metadata_json(output_dir)
    if not target_json:
        raise HTTPException(status_code=404, detail="Job not found")

    shorts = data.get("shorts") or []
    if clip_index < 0 or clip_index >= len(shorts):
        raise HTTPException(status_code=404, detail="Clip not found")

    base_name = os.path.basename(target_json).replace("_metadata.json", "")
    mem_clips = ((jobs.get(job_id) or {}).get("result") or {}).get("clips") or []
    clip = shorts[clip_index]

    url = None
    if clip_index < len(mem_clips):
        url = (mem_clips[clip_index] or {}).get("video_url")
    url = url or clip.get("video_url")
    raw_seg = url.split("?", 1)[0].split("/")[-1] if url else None
    filename = os.path.basename(_url_unquote(raw_seg)) if raw_seg else None
    path = os.path.join(output_dir, filename) if filename else ""
    if not (filename and os.path.exists(path)):
        filename = _canonical_clip_file(output_dir, base_name, clip_index)
        path = os.path.join(output_dir, filename) if filename else ""
    if not (filename and os.path.exists(path)):
        raise HTTPException(status_code=404, detail="Clip file not found on disk")

    raw_title = (
        clip.get("video_title_for_youtube_short")
        or clip.get("title")
        or f"clip_{clip_index + 1}"
    )
    safe_slug = re.sub(r"[^A-Za-z0-9]+", "_", str(raw_title)).strip("_")[:55]
    download_name = f"clip_{clip_index + 1:02d}_{safe_slug}.mp4" if safe_slug else f"clip_{clip_index + 1:02d}.mp4"

    return FileResponse(
        path,
        media_type="video/mp4",
        filename=download_name,
    )


@router.get("/api/jobs/{job_id}/download-all")
async def download_all_clips(
    job_id: str,
    request: Request,
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    """Bundle the current version of every clip of a job into one ZIP."""
    await _ensure_job_files(job_id, request)
    if job_id in jobs:
        await _resolve_guard(request, job_guard)(jobs[job_id])

    output_dir = os.path.join(OUTPUT_DIR, job_id)
    target_json, data = _pick_metadata_json(output_dir)
    if not target_json:
        raise HTTPException(status_code=404, detail="Job not found")

    base_name = os.path.basename(target_json).replace('_metadata.json', '')
    mem_clips = ((jobs.get(job_id) or {}).get('result') or {}).get('clips') or []

    files = []
    for i, clip in enumerate(data.get('shorts', [])):
        url = None
        if i < len(mem_clips):
            url = (mem_clips[i] or {}).get('video_url')
        url = url or clip.get('video_url')
        raw_seg = url.split('?', 1)[0].split('/')[-1] if url else None
        filename = os.path.basename(_url_unquote(raw_seg)) if raw_seg else None
        path = os.path.join(output_dir, filename) if filename else ""
        if not (filename and os.path.exists(path)):
            filename = _canonical_clip_file(output_dir, base_name, i)
            path = os.path.join(output_dir, filename) if filename else ""
        if filename and os.path.exists(path):
            files.append((i, path))

    if not files:
        raise HTTPException(status_code=404, detail="No clip files found for this job")

    zip_path = os.path.join(output_dir, f"clips_{int(time.time())}.zip")

    def build_zip():
        with zipfile.ZipFile(zip_path, 'w', zipfile.ZIP_STORED) as zf:
            for i, path in files:
                zf.write(path, arcname=f"clip_{i + 1:02d}_{os.path.basename(path)}")

    loop = asyncio.get_event_loop()
    await loop.run_in_executor(None, build_zip)

    return FileResponse(
        zip_path,
        media_type="application/zip",
        filename=f"shortscraft_clips_{job_id[:8]}.zip",
        background=BackgroundTask(os.remove, zip_path),
    )


# --- Project restore (paid mode) --------------------------------------------
_restore_locks: Dict[str, asyncio.Lock] = {}
_JOB_ID_RE = re.compile(r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')


async def _restore_job_files(job_id: str, proj, user_id: str) -> bool:
    """Bring a project's working files back from R2 and register the job."""
    from cloud import storage as cloud_storage

    pulled = False
    lock = _restore_locks.setdefault(job_id, asyncio.Lock())
    async with lock:
        job_dir = os.path.join(OUTPUT_DIR, job_id)

        needed = {os.path.basename(proj.metadata_r2_key)}
        for c in (proj.state or {}).get("clips", []):
            for k in ("original_file", "server_file"):
                if c.get(k):
                    needed.add(c[k])
        if os.path.isdir(job_dir) and all(
            os.path.exists(os.path.join(job_dir, f)) for f in needed
        ):
            os.utime(job_dir, None)
        else:
            prefix = cloud_storage.job_key(user_id, job_id, "")
            keys = await asyncio.to_thread(cloud_storage.list_keys, prefix)
            if not keys:
                raise HTTPException(status_code=502,
                                    detail="Project files are no longer available")
            tmp_dir = job_dir + ".restoring"
            shutil.rmtree(tmp_dir, ignore_errors=True)
            os.makedirs(tmp_dir, exist_ok=True)
            sem = asyncio.Semaphore(3)

            async def _download(key):
                fname = os.path.basename(key)
                if not fname:
                    return
                async with sem:
                    await asyncio.to_thread(
                        cloud_storage.download_file, key, os.path.join(tmp_dir, fname))

            try:
                await asyncio.gather(*(_download(k) for k in keys))
            except Exception as e:
                shutil.rmtree(tmp_dir, ignore_errors=True)
                raise HTTPException(status_code=502, detail=f"Restore download failed: {e}")
            with open(os.path.join(tmp_dir, ".owner"), "w") as f:
                f.write(user_id)
            pulled = True
            if os.path.isdir(job_dir):
                for fname in os.listdir(tmp_dir):
                    shutil.move(os.path.join(tmp_dir, fname), os.path.join(job_dir, fname))
                shutil.rmtree(tmp_dir, ignore_errors=True)
                os.utime(job_dir, None)
            else:
                os.rename(tmp_dir, job_dir)

        target_json, data = _pick_metadata_json(job_dir)
        if not target_json:
            raise HTTPException(status_code=502, detail="Project metadata missing")
        base_name = os.path.basename(target_json).replace('_metadata.json', '')
        clips = data.get('shorts', [])
        for i, clip in enumerate(clips):
            if not clip.get('video_url'):
                clip['video_url'] = _clip_video_url(
                    job_id, _canonical_clip_file(job_dir, base_name, i))
        jobs[job_id] = {
            'status': 'completed',
            'logs': ["♻️ Project restored from your library."],
            'output_dir': job_dir,
            'user_id': user_id,
            'result': {'clips': clips, 'cost_analysis': data.get('cost_analysis')},
        }
    if pulled:
        print(f"♻️  Restored {job_id} from the library (working files were gone).")
    return pulled


async def _restore_for_public_path(job_id: str) -> bool:
    """Restorer for the /videos mount."""
    if not BILLING_ENABLED or not _JOB_ID_RE.match(job_id or ""):
        return False
    from sqlalchemy import select
    from cloud.models import Project
    from cloud import database as cloud_db
    async with cloud_db.session() as s:
        proj = (await s.execute(
            select(Project).where(Project.job_id == job_id)
        )).scalar_one_or_none()
    if proj is None:
        return False
    try:
        await _restore_job_files(job_id, proj, str(proj.user_id))
    except HTTPException as e:
        print(f"⚠️  /videos restore of {job_id} failed: {e.detail}")
        return False
    except Exception as e:
        print(f"⚠️  /videos restore of {job_id} failed: {e}")
        return False
    return True


async def _ensure_job_files(job_id: str, request: Request) -> bool:
    """Make a completed job usable again after its working files vanished."""
    job_dir = os.path.join(OUTPUT_DIR, job_id)
    if job_id in jobs and glob.glob(os.path.join(job_dir, "*_metadata.json")):
        return True
    if not BILLING_ENABLED:
        return False
    try:
        await restore_project(job_id, request)
        return True
    except HTTPException:
        return False
    except Exception as e:
        print(f"⚠️  Auto-restore failed for {job_id}: {e}")
        return False
