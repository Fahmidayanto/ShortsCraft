import os
import glob
import json
import re
from datetime import datetime, timezone
from typing import Optional, List, Dict, Any
from fastapi import APIRouter, Request, HTTPException

from core.config import OUTPUT_DIR, UPLOAD_DIR, BILLING_ENABLED
from core.state import jobs

if BILLING_ENABLED:
    from cloud import videos as cloud_videos
else:
    cloud_videos = None

router = APIRouter(tags=["Projects & History"])


def _recover_jobs_from_disk():
    """Call the disk recovery routine in app if available."""
    try:
        import app
        if hasattr(app, "_recover_jobs_from_disk"):
            app._recover_jobs_from_disk()
    except Exception as e:
        print(f"⚠️ Could not invoke _recover_jobs_from_disk: {e}")


def _locate_source(job_id: str) -> Optional[str]:
    """Locate source video for a job via app helper."""
    try:
        import app
        if hasattr(app, "_locate_source"):
            return app._locate_source(job_id)
    except Exception:
        pass
    return None


async def _restore_job_files(job_id: str, proj: Any, user_id: str) -> bool:
    """Restore job files via app helper."""
    try:
        import app
        if hasattr(app, "_restore_job_files"):
            return await app._restore_job_files(job_id, proj, user_id)
    except Exception as e:
        print(f"⚠️ Could not invoke _restore_job_files: {e}")
    return False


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


def _get_or_create_thumbnail(job_dir: str, jid: str, clip_idx: int, mp4_path: Optional[str]) -> Optional[str]:
    """Retrieve or generate a lightweight JPEG thumbnail for a clip."""
    if not job_dir or not os.path.isdir(job_dir):
        return None
    thumb_name = f"thumb_clip_{clip_idx + 1}.jpg"
    thumb_path = os.path.join(job_dir, thumb_name)
    if os.path.isfile(thumb_path) and os.path.getsize(thumb_path) > 0:
        return f"/videos/{jid}/{thumb_name}"

    existing = glob.glob(os.path.join(job_dir, f"*_clip_{clip_idx + 1}*.jpg"))
    if existing and os.path.getsize(existing[0]) > 0:
        return f"/videos/{jid}/{os.path.basename(existing[0])}"

    # 1. Locate clip MP4 in job_dir if not supplied
    if not mp4_path or not os.path.isfile(mp4_path):
        subs = glob.glob(os.path.join(job_dir, f"subtitled_*_clip_{clip_idx + 1}.mp4"))
        if subs and os.path.isfile(subs[0]):
            mp4_path = subs[0]
        else:
            cands = [
                f for f in glob.glob(os.path.join(job_dir, f"*_clip_{clip_idx + 1}.mp4"))
                if not os.path.basename(f).startswith("temp_")
            ]
            if cands and os.path.isfile(cands[0]):
                mp4_path = cands[0]
            else:
                any_cands = glob.glob(os.path.join(job_dir, f"*_clip_{clip_idx + 1}.mp4"))
                if any_cands and os.path.isfile(any_cands[0]):
                    mp4_path = any_cands[0]
                else:
                    temps = glob.glob(os.path.join(job_dir, f"temp_*_clip_{clip_idx + 1}.mp4"))
                    if temps and os.path.isfile(temps[0]):
                        mp4_path = temps[0]

    # 2. Extract frame from the clip MP4 directly
    if mp4_path and os.path.isfile(mp4_path):
        try:
            import cv2
            cap = cv2.VideoCapture(mp4_path)
            cap.set(cv2.CAP_PROP_POS_MSEC, 1000)
            ok, frame = cap.read()
            if not ok:
                cap.set(cv2.CAP_PROP_POS_MSEC, 500)
                ok, frame = cap.read()
            if not ok:
                cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                ok, frame = cap.read()
            cap.release()
            if ok and frame is not None:
                h, w = frame.shape[:2]
                if w > 720:
                    nh = int(h * (720.0 / w))
                    frame = cv2.resize(frame, (720, nh), interpolation=getattr(cv2, "INTER_LANCZOS4", cv2.INTER_AREA))
                cv2.imwrite(thumb_path, frame, [cv2.IMWRITE_JPEG_QUALITY, 95])
                if os.path.isfile(thumb_path) and os.path.getsize(thumb_path) > 0:
                    return f"/videos/{jid}/{thumb_name}"
        except Exception:
            pass

        # ffmpeg fallback
        try:
            import subprocess
            cmd = [
                "ffmpeg", "-y", "-ss", "00:00:01.000", "-i", mp4_path,
                "-vframes", "1", "-vf", "scale='min(720,iw)':-2", "-q:v", "2", thumb_path
            ]
            res = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)
            if res.returncode == 0 and os.path.isfile(thumb_path) and os.path.getsize(thumb_path) > 0:
                return f"/videos/{jid}/{thumb_name}"
            # Retry at 0.5s or 0s if clip was shorter than 1.0s
            cmd[3] = "00:00:00.500"
            res = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)
            if res.returncode == 0 and os.path.isfile(thumb_path) and os.path.getsize(thumb_path) > 0:
                return f"/videos/{jid}/{thumb_name}"
            cmd[3] = "00:00:00.000"
            res = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)
            if res.returncode == 0 and os.path.isfile(thumb_path) and os.path.getsize(thumb_path) > 0:
                return f"/videos/{jid}/{thumb_name}"
        except Exception:
            pass

    # 3. Fallback: extract from original source video
    try:
        meta_files = glob.glob(os.path.join(job_dir, "*_metadata.json"))
        if meta_files:
            with open(meta_files[0], "r", encoding="utf-8") as mf:
                mdata = json.load(mf)
            shorts = mdata.get("shorts", [])
            if clip_idx < len(shorts):
                st = float(shorts[clip_idx].get("start", 0)) + 0.5
                src_cands = (
                    glob.glob(os.path.join(UPLOAD_DIR, f"{jid}_*.mp4"))
                    + glob.glob(os.path.join(job_dir, f"{jid}_*.mp4"))
                    + glob.glob(os.path.join(UPLOAD_DIR, f"*{jid}*.mp4"))
                )
                src_video = src_cands[0] if src_cands else None
                if not src_video and mdata.get("source_video"):
                    for base in (job_dir, UPLOAD_DIR):
                        cand = os.path.join(base, mdata["source_video"])
                        if os.path.isfile(cand):
                            src_video = cand
                            break
                if src_video and os.path.isfile(src_video):
                    import subprocess
                    cmd = [
                        "ffmpeg", "-y", "-ss", str(st), "-i", src_video,
                        "-vframes", "1", "-vf", "scale='min(480,iw)':-2", "-q:v", "3", thumb_path
                    ]
                    res = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)
                    if res.returncode == 0 and os.path.isfile(thumb_path) and os.path.getsize(thumb_path) > 0:
                        return f"/videos/{jid}/{thumb_name}"
    except Exception:
        pass

    return None


def _get_or_create_landscape_cover(job_dir: str, jid: str) -> Optional[str]:
    """Retrieve or generate a 16:9 landscape cover from the source video or YouTube thumbnail."""
    if not job_dir or not os.path.isdir(job_dir):
        return None

    # 1. Existing cover files
    for name in ("thumb_cover.jpg", "thumb_16x9_original.jpg", "thumb_16x9.jpg", "thumb_youtube.jpg"):
        p = os.path.join(job_dir, name)
        if os.path.isfile(p) and os.path.getsize(p) > 0:
            return f"/videos/{jid}/{name}"

    # Check for any downloaded youtube thumbnail (.jpg, .webp, .png)
    for ext in ("jpg", "jpeg", "webp", "png"):
        cands = glob.glob(os.path.join(job_dir, f"*.{ext}")) + glob.glob(os.path.join(UPLOAD_DIR, f"{jid}*.{ext}"))
        for c in cands:
            bname = os.path.basename(c)
            if not bname.startswith("thumb_clip_") and os.path.isfile(c) and os.path.getsize(c) > 0:
                try:
                    import cv2
                    img = cv2.imread(c)
                    if img is not None:
                        h, w = img.shape[:2]
                        if w > h:
                            dst = os.path.join(job_dir, "thumb_cover.jpg")
                            if w > 1280:
                                img = cv2.resize(img, (1280, int(h * 1280 / w)))
                            cv2.imwrite(dst, img, [cv2.IMWRITE_JPEG_QUALITY, 88])
                            return f"/videos/{jid}/thumb_cover.jpg"
                except Exception:
                    pass

    # 2. Extract 16:9 landscape frame from original source video
    src_cands = (
        glob.glob(os.path.join(UPLOAD_DIR, f"{jid}_*.mp4"))
        + glob.glob(os.path.join(job_dir, f"{jid}_*.mp4"))
        + glob.glob(os.path.join(UPLOAD_DIR, f"*{jid}*.mp4"))
    )
    src_video = src_cands[0] if src_cands else None
    if not src_video:
        meta_files = glob.glob(os.path.join(job_dir, "*_metadata.json"))
        if meta_files:
            try:
                with open(meta_files[0], "r", encoding="utf-8") as mf:
                    mdata = json.load(mf)
                if mdata.get("source_video"):
                    for base in (job_dir, UPLOAD_DIR):
                        cand = os.path.join(base, mdata["source_video"])
                        if os.path.isfile(cand):
                            src_video = cand
                            break
            except Exception:
                pass

    if src_video and os.path.isfile(src_video):
        dst = os.path.join(job_dir, "thumb_cover.jpg")
        try:
            import cv2
            cap = cv2.VideoCapture(src_video)
            for pos_ms in (5000, 2000, 500, 0):
                cap.set(cv2.CAP_PROP_POS_MSEC, pos_ms)
                ok, frame = cap.read()
                if ok and frame is not None:
                    h, w = frame.shape[:2]
                    if w >= h:
                        if w > 1280:
                            nh = int(h * (1280.0 / w))
                            frame = cv2.resize(frame, (1280, nh))
                        cv2.imwrite(dst, frame, [cv2.IMWRITE_JPEG_QUALITY, 88])
                        cap.release()
                        if os.path.isfile(dst) and os.path.getsize(dst) > 0:
                            return f"/videos/{jid}/thumb_cover.jpg"
            cap.release()
        except Exception:
            pass

        try:
            import subprocess
            cmd = [
                "ffmpeg", "-y", "-ss", "00:00:05.000", "-i", src_video,
                "-vframes", "1", "-vf", "scale='min(1280,iw)':-2", "-q:v", "3", dst
            ]
            res = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)
            if res.returncode == 0 and os.path.isfile(dst) and os.path.getsize(dst) > 0:
                return f"/videos/{jid}/thumb_cover.jpg"
        except Exception:
            pass

    return None


@router.get("/api/history")
async def get_history(request: Request):
    if BILLING_ENABLED:
        from cloud.videos import history as cloud_history
        return await cloud_history(request)

    # Local / Self-hosted fallback: scan completed jobs from disk/memory
    _recover_jobs_from_disk()
    items = []
    for jid, jdata in list(jobs.items()):
        if jdata.get("status") == "completed":
            clips = jdata.get("result", {}).get("clips", [])
            job_dir = jdata.get("output_dir") or os.path.join(OUTPUT_DIR, jid)
            created_at = jdata.get("created_at") or _get_project_timestamp(job_dir)

            for i, c in enumerate(clips):
                v_url = c.get("video_url")
                mp4_file = None
                if not v_url and os.path.isdir(job_dir):
                    mp4s = glob.glob(os.path.join(job_dir, f"*_clip_{i+1}.mp4"))
                    if mp4s:
                        mp4_file = mp4s[0]
                        v_url = f"/videos/{jid}/{os.path.basename(mp4s[0])}"
                elif v_url and os.path.isdir(job_dir):
                    candidate = os.path.join(job_dir, os.path.basename(v_url))
                    if os.path.isfile(candidate):
                        mp4_file = candidate

                thumb_name = f"thumb_clip_{i + 1}.jpg"
                thumb_path = os.path.join(job_dir, thumb_name)
                if os.path.isfile(thumb_path) and os.path.getsize(thumb_path) > 0:
                    thumb_url = f"/videos/{jid}/{thumb_name}"
                else:
                    thumb_url = _get_or_create_thumbnail(job_dir, jid, i, mp4_file) or c.get("thumbnail_url") or f"/videos/{jid}/{thumb_name}"

                safe_title = c.get("video_title_for_youtube_short") or c.get("title") or f"Clip {i+1}"
                duration = None
                if c.get("end") is not None and c.get("start") is not None:
                    duration = round(float(c["end"]) - float(c["start"]), 2)
                items.append({
                    "id": f"{jid}_{i}",
                    "job_id": jid,
                    "clip_index": i,
                    "title": safe_title,
                    "created_at": created_at,
                    "duration": duration,
                    "filename": v_url.split("/")[-1] if v_url else None,
                    "view_url": v_url,
                    "download_url": v_url,
                    "thumbnail_url": thumb_url,
                })
    items.sort(key=lambda x: (x.get("created_at") or "", -(x.get("clip_index") or 0)), reverse=True)
    return {"videos": items}


@router.get("/api/projects")
async def get_projects(request: Request):
    if BILLING_ENABLED:
        from cloud.videos import list_projects as cloud_list_projects
        return await cloud_list_projects(request)

    _recover_jobs_from_disk()
    projs = []
    for jid, jdata in list(jobs.items()):
        if jdata.get("status") == "completed":
            clips = jdata.get("result", {}).get("clips", [])
            job_dir = jdata.get("output_dir") or os.path.join(OUTPUT_DIR, jid)
            created_at = jdata.get("created_at") or _get_project_timestamp(job_dir)
            first_title = None
            if clips:
                first_title = clips[0].get("video_title_for_youtube_short")
            if not first_title and os.path.isdir(job_dir):
                meta_files = glob.glob(os.path.join(job_dir, "*_metadata.json"))
                if meta_files:
                    first_title = os.path.basename(meta_files[0]).replace("_metadata.json", "")

            first_thumb = None
            if os.path.isdir(job_dir):
                thumb_path = os.path.join(job_dir, "thumb_clip_1.jpg")
                if os.path.isfile(thumb_path) and os.path.getsize(thumb_path) > 0:
                    first_thumb = f"/videos/{jid}/thumb_clip_1.jpg"
                else:
                    first_thumb = _get_or_create_thumbnail(job_dir, jid, 0, None)
            if not first_thumb and clips and clips[0].get("thumbnail_url"):
                first_thumb = clips[0].get("thumbnail_url")

            cover_thumb = _get_or_create_landscape_cover(job_dir, jid)

            projs.append({
                "job_id": jid,
                "title": first_title or f"Project {jid[:8]}",
                "created_at": created_at,
                "clips_count": len(clips),
                "status": "completed",
                "thumbnail_url": first_thumb,
                "cover_url": cover_thumb or first_thumb,
            })
    projs.sort(key=lambda x: x.get("created_at") or "", reverse=True)
    return {"projects": projs}


@router.post("/api/projects/{job_id}/restore")
async def restore_project(job_id: str, request: Request):
    if not BILLING_ENABLED:
        _recover_jobs_from_disk()
        if job_id not in jobs:
            raise HTTPException(status_code=404, detail="Project not found on disk")
        jdata = jobs[job_id]
        title = None
        clips = jdata.get("result", {}).get("clips", [])
        if clips:
            title = clips[0].get("video_title_for_youtube_short")
        has_source = bool(_locate_source(job_id))
        return {
            "job_id": job_id,
            "status": "completed",
            "result": jdata.get("result"),
            "project_state": None,
            "title": title or f"Project {job_id[:8]}",
            "has_source": has_source,
        }
    from sqlalchemy import select
    from cloud.auth import get_current_user_required
    from cloud.models import Project
    from cloud import database as cloud_db

    user = await get_current_user_required(request)
    async with cloud_db.session() as s:
        proj = (await s.execute(
            select(Project).where(Project.job_id == job_id)
        )).scalar_one_or_none()
    if proj is None or str(proj.user_id) != str(user.id):
        raise HTTPException(status_code=404, detail="Project not found")

    await _restore_job_files(job_id, proj, str(user.id))
    has_source = bool(_locate_source(job_id))
    return {
        "job_id": job_id,
        "status": "completed",
        "result": jobs[job_id]["result"],
        "project_state": proj.state,
        "title": proj.title,
        "has_source": has_source,
    }
