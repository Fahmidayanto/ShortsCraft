"""Local Background Social Scheduler for ShortsCraft.

Persists scheduled posts to JSON and periodically triggers native publishing
via TikTok, YouTube, and Instagram OAuth APIs when due.
"""

import asyncio
import json
import logging
import os
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

try:
    from .social_publishers import publish_clip_native, refresh_platform_publish_status
except (ImportError, ValueError):
    from services.social_publishers import publish_clip_native, refresh_platform_publish_status

logger = logging.getLogger("shortscraft.scheduler")

DATA_DIR = Path(__file__).resolve().parent / "data"
SCHEDULED_FILE = DATA_DIR / "social_scheduled.json"
DATA_DIR.mkdir(parents=True, exist_ok=True)
MAX_PUBLISH_ATTEMPTS = 3
RETRY_DELAYS_SECONDS = (60, 300)


def _load_json(file_path: Path) -> Dict[str, Any]:
    if not file_path.exists():
        return {}
    try:
        with open(file_path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception as e:
        logger.warning(f"Error loading {file_path}: {e}")
        return {}


def _save_json(file_path: Path, data: Dict[str, Any]) -> None:
    temp_path = file_path.with_suffix(".tmp")
    with open(temp_path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    temp_path.replace(file_path)


def _parse_iso_to_utc(iso_str: str, timezone_name: str = "UTC") -> Optional[datetime]:
    """Parse ISO date string safely to UTC datetime object."""
    if not iso_str:
        return None
    try:
        clean = iso_str.strip()
        if clean.endswith("Z"):
            clean = clean[:-1] + "+00:00"
        dt = datetime.fromisoformat(clean)
        if dt.tzinfo is None:
            try:
                local_timezone = ZoneInfo(timezone_name or "UTC")
            except ZoneInfoNotFoundError:
                logger.warning("Unknown schedule timezone '%s'; using UTC", timezone_name)
                local_timezone = timezone.utc
            dt = dt.replace(tzinfo=local_timezone)
        return dt.astimezone(timezone.utc)
    except Exception as e:
        logger.warning(f"Failed to parse scheduled_date '{iso_str}': {e}")
        return None


def add_scheduled_post(
    job_id: str,
    clip_index: int,
    video_path: str,
    title: str,
    description: str,
    platforms: List[str],
    scheduled_date: str,
    timezone_name: str = "UTC",
) -> Dict[str, Any]:
    """Add a new post to the local schedule queue."""
    store = _load_json(SCHEDULED_FILE)
    posts = store.get("posts", [])

    post_id = f"sched_{int(time.time())}_{os.urandom(3).hex()}"
    new_post = {
        "id": post_id,
        "job_id": job_id,
        "clip_index": clip_index,
        "video_path": video_path,
        "title": title or "Viral Short",
        "description": description or "",
        "platforms": [p.lower() for p in platforms],
        "scheduled_date": scheduled_date,
        "timezone": timezone_name,
        "status": "pending",
        "created_at": datetime.now(timezone.utc).isoformat(),
        "published_at": None,
        "error": None,
        "publish_result": None,
        "platform_results": {},
        "attempts": 0,
        "next_attempt_at": None,
    }

    posts.append(new_post)
    store["posts"] = posts
    _save_json(SCHEDULED_FILE, store)
    logger.info(f"✅ Post scheduled: {post_id} on {platforms} for {scheduled_date}")
    return new_post


def get_scheduled_posts(status: Optional[str] = None) -> List[Dict[str, Any]]:
    """Get scheduled posts, optionally filtered by status, sorted by scheduled_date."""
    store = _load_json(SCHEDULED_FILE)
    posts = store.get("posts", [])
    if status:
        posts = [p for p in posts if p.get("status") == status]
    posts.sort(key=lambda p: p.get("scheduled_date") or "")
    return posts


def get_scheduled_post(post_id: str) -> Optional[Dict[str, Any]]:
    """Retrieve a single scheduled post by ID."""
    store = _load_json(SCHEDULED_FILE)
    for p in store.get("posts", []):
        if p.get("id") == post_id:
            return p
    return None


def cancel_scheduled_post(post_id: str) -> bool:
    """Cancel or remove a pending post from the local schedule queue."""
    store = _load_json(SCHEDULED_FILE)
    posts = store.get("posts", [])
    found = False
    new_posts = []

    for p in posts:
        if p.get("id") == post_id:
            found = True
            # If still pending, delete it or mark cancelled
            continue
        new_posts.append(p)

    if found:
        store["posts"] = new_posts
        _save_json(SCHEDULED_FILE, store)
        logger.info(f"🗑️ Post cancelled: {post_id}")
        return True
    return False


async def check_and_run_due_posts(now_utc: Optional[datetime] = None) -> int:
    """Scan the schedule store and execute any posts that are past due."""
    store = _load_json(SCHEDULED_FILE)
    posts = store.get("posts", [])
    now_utc = now_utc or datetime.now(timezone.utc)
    if now_utc.tzinfo is None:
        now_utc = now_utc.replace(tzinfo=timezone.utc)
    else:
        now_utc = now_utc.astimezone(timezone.utc)
    executed_count = 0
    modified = False

    for post in posts:
        if post.get("status") not in {"pending", "processing", "awaiting_user"}:
            continue

        target_dt = _parse_iso_to_utc(
            post.get("scheduled_date", ""), post.get("timezone", "UTC")
        )
        if not target_dt or target_dt > now_utc:
            continue

        next_attempt_at = _parse_iso_to_utc(post.get("next_attempt_at", ""))
        if next_attempt_at and next_attempt_at > now_utc:
            continue

        # Post is due for publishing!
        post_id = post.get("id")
        video_path = post.get("video_path")
        platforms = post.get("platforms", [])
        platform_results = post.get("platform_results") or {}
        processing_platforms = [
            platform for platform in platforms
            if platform_results.get(platform, {}).get("pending")
        ]
        for platform in processing_platforms:
            platform_results[platform] = await refresh_platform_publish_status(
                platform, platform_results[platform]
            )
        post["platform_results"] = platform_results

        remaining_platforms = [
            platform for platform in platforms
            if not platform_results.get(platform, {}).get("success")
        ]
        if not remaining_platforms:
            post["status"] = "published"
            post["published_at"] = post.get("published_at") or now_utc.isoformat()
            modified = True
            continue
        still_processing = [
            platform for platform in remaining_platforms
            if platform_results.get(platform, {}).get("pending")
        ]
        if still_processing:
            post["status"] = (
                "awaiting_user"
                if any(platform_results[p].get("requires_user_action") for p in still_processing)
                else "processing"
            )
            post["next_attempt_at"] = datetime.fromtimestamp(
                now_utc.timestamp() + 30, tz=timezone.utc
            ).isoformat()
            post["publish_result"] = {
                "success": False,
                "results": platform_results,
            }
            modified = True
            continue
        title = post.get("title", "Viral Short")
        description = post.get("description", "")

        logger.info("Executing scheduled post %s (%s) to %s", post_id, title, remaining_platforms)
        post["status"] = "publishing"
        post["attempts"] = int(post.get("attempts") or 0) + 1
        post["next_attempt_at"] = None
        modified = True

        # Save state before dispatch
        _save_json(SCHEDULED_FILE, store)

        # Execute upload
        try:
            res = await publish_clip_native(
                video_path=video_path,
                title=title,
                description=description,
                platforms=remaining_platforms,
            )
            platform_results.update(res.get("results") or {})
            post["platform_results"] = platform_results
            failed_platforms = [
                platform for platform in platforms
                if not platform_results.get(platform, {}).get("success")
            ]
            processing_platforms = [
                platform for platform in failed_platforms
                if platform_results.get(platform, {}).get("pending")
            ]
            if not failed_platforms:
                post["status"] = "published"
                post["published_at"] = now_utc.isoformat()
                post["publish_result"] = {
                    "success": True,
                    "results": platform_results,
                }
                post["error"] = None
                logger.info("Post %s published successfully", post_id)
            elif processing_platforms and len(processing_platforms) == len(failed_platforms):
                post["status"] = (
                    "awaiting_user"
                    if any(platform_results[p].get("requires_user_action") for p in processing_platforms)
                    else "processing"
                )
                post["next_attempt_at"] = datetime.fromtimestamp(
                    now_utc.timestamp() + 30, tz=timezone.utc
                ).isoformat()
                post["publish_result"] = {
                    "success": False,
                    "results": platform_results,
                }
                post["error"] = None
            else:
                post["publish_result"] = {
                    "success": False,
                    "results": platform_results,
                }
                post["error"] = "; ".join(
                    f"{platform}: {platform_results.get(platform, {}).get('error', 'Publishing unsuccessful')}"
                    for platform in failed_platforms
                )
                if post["attempts"] >= MAX_PUBLISH_ATTEMPTS:
                    post["status"] = "failed"
                else:
                    delay_index = min(post["attempts"] - 1, len(RETRY_DELAYS_SECONDS) - 1)
                    retry_at = now_utc.timestamp() + RETRY_DELAYS_SECONDS[delay_index]
                    post["status"] = "pending"
                    post["next_attempt_at"] = datetime.fromtimestamp(
                        retry_at, tz=timezone.utc
                    ).isoformat()
                if post["status"] == "failed":
                    logger.error("Post %s failed after retries: %s", post_id, post["error"])
                else:
                    logger.warning("Post %s will retry at %s", post_id, post["next_attempt_at"])
        except Exception as exc:
            for platform in remaining_platforms:
                platform_results[platform] = {
                    "platform": platform,
                    "success": False,
                    "error": str(exc),
                }
            post["platform_results"] = platform_results
            post["error"] = str(exc)
            if post["attempts"] >= MAX_PUBLISH_ATTEMPTS:
                post["status"] = "failed"
            else:
                delay_index = min(post["attempts"] - 1, len(RETRY_DELAYS_SECONDS) - 1)
                retry_at = now_utc.timestamp() + RETRY_DELAYS_SECONDS[delay_index]
                post["status"] = "pending"
                post["next_attempt_at"] = datetime.fromtimestamp(
                    retry_at, tz=timezone.utc
                ).isoformat()
            logger.error(f"❌ Exception publishing {post_id}: {exc}", exc_info=True)

        executed_count += 1
        modified = True

    if modified:
        _save_json(SCHEDULED_FILE, store)

    return executed_count


async def start_social_scheduler_loop(interval_seconds: int = 30) -> None:
    """Continuous background loop checking for due posts."""
    logger.info(f"⏱️ Social scheduler loop started (interval: {interval_seconds}s)")
    while True:
        try:
            await check_and_run_due_posts()
        except asyncio.CancelledError:
            logger.info("Social scheduler loop cancelled.")
            break
        except Exception as e:
            logger.error(f"Error in social scheduler tick: {e}", exc_info=True)
        await asyncio.sleep(interval_seconds)
