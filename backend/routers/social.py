import os
import sys
import time
import json
from datetime import datetime, timezone, timedelta
from typing import Optional, List
import httpx
from fastapi import APIRouter, Request, HTTPException, Depends
from fastapi.responses import HTMLResponse, RedirectResponse
from pydantic import BaseModel

from core.config import (
    OUTPUT_DIR,
    TIKTOK_POST_MODE,
    BILLING_ENABLED,
    AUTH_ENABLED,
)
from core.security import is_masked_key
from core.state import jobs
from core.dependencies import (
    _user_from_request,
    JobOwnerGuard,
    get_current_job_owner,
    _resolve_guard,
    _ensure_job_files,
)
from services.social_oauth import (
    get_auth_url,
    exchange_code_for_token,
    get_connected_accounts,
    disconnect_account,
    get_app_credentials,
    save_app_credentials,
    get_redirect_base,
    sync_user_profile,
    TOKENS_FILE,
    _load_json,
    _save_json,
)
from services.social_publishers import publish_clip_native

if BILLING_ENABLED:
    import cloud
    from cloud import managed_keys
else:
    cloud = None
    managed_keys = None

if AUTH_ENABLED and not BILLING_ENABLED:
    import cloud

router = APIRouter(tags=["Social"])


def _safe_under(base_dir: str, user_rel_path: str) -> Optional[str]:
    """Resolve ``user_rel_path`` under ``base_dir`` and reject path traversal."""
    base = os.path.realpath(base_dir)
    target = os.path.realpath(os.path.join(base, user_rel_path))
    if target == base or target.startswith(base + os.sep):
        return target
    return None


async def resolve_upload_post(request: Request, body_key: Optional[str] = None):
    """Resolve the Upload-Post key and the profile to post as.

    Returns ``(api_key, forced_profile_username_or_None)``. Cloud is paid-only:
    an entitled user gets the managed key + their own forced profile (body key /
    user_id ignored); a non-entitled user gets ``(None, None)``. Self-host keeps
    BYOK: header, then body key, then DB, then env.
    """
    app_mod = sys.modules.get("app")
    billing_on = getattr(app_mod, "BILLING_ENABLED", BILLING_ENABLED) if app_mod else BILLING_ENABLED
    auth_on = getattr(app_mod, "AUTH_ENABLED", AUTH_ENABLED) if app_mod else AUTH_ENABLED
    mk = getattr(app_mod, "managed_keys", managed_keys) if app_mod else managed_keys
    cld = getattr(app_mod, "cloud", cloud) if app_mod else cloud
    user_fn = getattr(app_mod, "_user_from_request", _user_from_request) if app_mod else _user_from_request

    if billing_on:
        user = await user_fn(request)
        if mk and mk.has_active_entitlement(user):
            profile = await cld.social_profiles.ensure_profile(user)
            return mk.upload_post_key(), profile
        return None, None
    header = request.headers.get("X-Upload-Post-Key")
    key = header or body_key
    if key and not is_masked_key(key):
        return key, None
    if auth_on:
        try:
            from cloud import persistence
            from cloud.user_routes import require_auth
            user = await require_auth(request)
            if user:
                key_rec = await persistence.get_user_byok_key_plain(user.id, "uploadpost")
                if key_rec and key_rec.get("api_key"):
                    return key_rec["api_key"], None
        except Exception:
            pass
    return os.environ.get("UPLOAD_POST_API_KEY"), None


def resolve_post_profile(forced_profile: Optional[str], client_profile: Optional[str]) -> str:
    """The Upload-Post profile to act as, for posting/scheduling/analytics.

    Fails closed on purpose. In cloud mode the client value is never consulted:
    either the server knows the caller's profile or the request is refused.
    """
    app_mod = sys.modules.get("app")
    billing_on = getattr(app_mod, "BILLING_ENABLED", BILLING_ENABLED) if app_mod else BILLING_ENABLED
    if billing_on:
        if not forced_profile:
            raise HTTPException(
                status_code=503,
                detail="Could not resolve your social profile. Please try again.")
        return forced_profile
    profile = forced_profile or client_profile
    if not profile:
        raise HTTPException(status_code=400, detail="Missing Upload-Post user profile")
    return profile


class SocialPostRequest(BaseModel):
    job_id: str
    clip_index: int
    api_key: Optional[str] = None  # BYOK; ignored for managed users
    user_id: Optional[str] = None  # BYOK profile; ignored for managed users
    platforms: List[str]  # ["tiktok", "instagram", "youtube"]
    title: Optional[str] = None
    description: Optional[str] = None
    scheduled_date: Optional[str] = None  # ISO-8601 string
    timezone: Optional[str] = "UTC"


@router.post("/api/social/post")
async def post_to_socials(
    req: SocialPostRequest,
    request: Request,
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    app_mod = sys.modules.get("app")
    out_dir = getattr(app_mod, "OUTPUT_DIR", OUTPUT_DIR) if app_mod else OUTPUT_DIR
    ensure_fn = getattr(app_mod, "_ensure_job_files", _ensure_job_files) if app_mod else _ensure_job_files
    resolve_up_fn = getattr(app_mod, "resolve_upload_post", resolve_upload_post) if app_mod else resolve_upload_post
    resolve_prof_fn = getattr(app_mod, "resolve_post_profile", resolve_post_profile) if app_mod else resolve_post_profile

    guard = _resolve_guard(request, job_guard)
    await ensure_fn(req.job_id, request)
    if req.job_id not in jobs:
        job_dir = os.path.join(out_dir, req.job_id)
        results_path = os.path.join(job_dir, "results.json")
        if os.path.exists(results_path):
            try:
                with open(results_path, "r", encoding="utf-8") as f:
                    jobs[req.job_id] = {"result": json.load(f)}
            except Exception:
                pass
        if req.job_id not in jobs:
            raise HTTPException(status_code=404, detail="Job not found")

    upload_key, forced_profile = await resolve_up_fn(request, req.api_key)
    if not upload_key:
        from services.social_oauth import get_valid_token
        import services.social_scheduler as social_scheduler

        connected_platforms = []
        for p in req.platforms:
            tok = await get_valid_token(p.lower())
            if tok:
                connected_platforms.append(p.lower())

        if not connected_platforms:
            raise HTTPException(
                status_code=400,
                detail=f"No connected OAuth accounts found for {req.platforms}, and missing Upload-Post API key."
            )

        job = await guard(jobs[req.job_id])
        if 'result' not in job or 'clips' not in job['result']:
            raise HTTPException(status_code=400, detail="Job result not available")

        clip = job['result']['clips'][req.clip_index]
        filename = clip['video_url'].split('/')[-1]
        file_path = os.path.join(out_dir, req.job_id, filename)

        if not os.path.exists(file_path):
            raise HTTPException(status_code=404, detail=f"Video file not found: {file_path}")

        final_title = req.title or clip.get('title', 'Viral Short')
        final_description = req.description or clip.get('video_description_for_instagram') or clip.get('video_description_for_tiktok') or "Check this out!"

        if req.scheduled_date:
            scheduled_entry = social_scheduler.add_scheduled_post(
                job_id=req.job_id,
                clip_index=req.clip_index,
                video_path=file_path,
                title=final_title,
                description=final_description,
                platforms=connected_platforms,
                scheduled_date=req.scheduled_date,
                timezone_name=req.timezone or "UTC",
            )
            return {
                "success": True,
                "job_id": scheduled_entry["id"],
                "mode": "native_scheduled",
                "scheduled_date": req.scheduled_date,
                "platforms": connected_platforms,
                "message": f"Post successfully scheduled for {req.scheduled_date}"
            }
        else:
            pub_res = await publish_clip_native(
                video_path=file_path,
                title=final_title,
                description=final_description,
                platforms=connected_platforms
            )
            return pub_res

    post_user = resolve_prof_fn(forced_profile, req.user_id)

    job = await guard(jobs[req.job_id])
    if 'result' not in job or 'clips' not in job['result']:
        raise HTTPException(status_code=400, detail="Job result not available")

    try:
        clip = job['result']['clips'][req.clip_index]
        filename = clip['video_url'].split('/')[-1]
        file_path = os.path.join(out_dir, req.job_id, filename)

        if not os.path.exists(file_path):
            raise HTTPException(status_code=404, detail=f"Video file not found: {file_path}")

        final_title = req.title or clip.get('title', 'Viral Short')
        final_description = req.description or clip.get('video_description_for_instagram') or clip.get('video_description_for_tiktok') or "Check this out!"

        url = "https://api.upload-post.com/api/upload"
        headers = {
            "Authorization": f"Apikey {upload_key}"
        }

        data_payload = {
            "user": post_user,
            "title": final_title,
            "platform[]": req.platforms,
            "async_upload": "true"
        }

        if req.scheduled_date:
            data_payload["scheduled_date"] = req.scheduled_date
            if req.timezone:
                data_payload["timezone"] = req.timezone

        if "tiktok" in req.platforms:
            data_payload["tiktok_title"] = final_description
            data_payload["post_mode"] = TIKTOK_POST_MODE

        if "instagram" in req.platforms:
            data_payload["instagram_title"] = final_description
            data_payload["media_type"] = "REELS"

        if "youtube" in req.platforms:
            yt_title = req.title or clip.get('video_title_for_youtube_short', final_title)
            data_payload["youtube_title"] = yt_title
            data_payload["youtube_description"] = final_description
            data_payload["privacyStatus"] = "public"

        with open(file_path, "rb") as f:
            file_content = f.read()

        files = {
            "video": (filename, file_content, "video/mp4")
        }

        with httpx.Client(timeout=120.0) as client:
            print(f"📡 Sending to Upload-Post for platforms: {req.platforms}")
            response = client.post(url, headers=headers, data=data_payload, files=files)

        if response.status_code not in [200, 201, 202]:
            print(f"❌ Upload-Post Error: {response.text}")
            raise HTTPException(status_code=response.status_code, detail=f"Vendor API Error: {response.text}")

        return response.json()

    except Exception as e:
        print(f"❌ Social Post Exception: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/api/social/user")
async def get_social_user(request: Request):
    """Proxy to fetch user profiles from Upload-Post.

    BYOK: uses the caller's key and returns all profiles on that account.
    Managed: uses the server key but returns ONLY the caller's own profile.
    """
    app_mod = sys.modules.get("app")
    resolve_up_fn = getattr(app_mod, "resolve_upload_post", resolve_upload_post) if app_mod else resolve_upload_post
    api_key, forced_profile = await resolve_up_fn(request, None)
    if not api_key:
        raise HTTPException(status_code=400, detail="Missing X-Upload-Post-Key header")

    url = "https://api.upload-post.com/api/uploadposts/users"
    print(f"🔍 Fetching User ID from: {url}")
    headers = {"Authorization": f"Apikey {api_key}"}

    async with httpx.AsyncClient(timeout=30.0) as client:
        try:
            resp = await client.get(url, headers=headers)
            if resp.status_code != 200:
                print(f"❌ Upload-Post User Fetch Error: {resp.text}")
                raise HTTPException(status_code=resp.status_code, detail=f"Failed to fetch user: {resp.text}")

            data = resp.json()
            print(f"🔍 Upload-Post User Response: {data}")

            profiles_list = []
            if isinstance(data, dict):
                raw_profiles = data.get('profiles', [])
                if isinstance(raw_profiles, list):
                    for p in raw_profiles:
                        username = p.get('username')
                        if username:
                            socials = p.get('social_accounts', {})
                            connected = []
                            for platform in ['tiktok', 'instagram', 'youtube']:
                                account_info = socials.get(platform)
                                if isinstance(account_info, dict):
                                    connected.append(platform)

                            profiles_list.append({
                                "username": username,
                                "connected": connected
                            })

            if forced_profile is not None:
                profiles_list = [p for p in profiles_list if p.get("username") == forced_profile]

            if not profiles_list:
                return {"profiles": [], "error": "No profiles found"}

            return {"profiles": profiles_list}

        except Exception as e:
            raise HTTPException(status_code=500, detail=str(e))


# --- Social analytics (thin proxies over Upload-Post) ---

_analytics_times: dict = {}  # user_id -> [monotonic timestamps]
ANALYTICS_PER_HOUR = 60


def _check_analytics_rate(user_id):
    now = time.monotonic()
    times = _analytics_times.setdefault(str(user_id), [])
    times[:] = [t for t in times if now - t < 3600]
    if len(times) >= ANALYTICS_PER_HOUR:
        raise HTTPException(status_code=429,
                            detail="Too many analytics requests this hour. Please slow down.")
    times.append(now)


async def _social_analytics_auth(request: Request, byok_profile: Optional[str]):
    app_mod = sys.modules.get("app")
    billing_on = getattr(app_mod, "BILLING_ENABLED", BILLING_ENABLED) if app_mod else BILLING_ENABLED
    resolve_up_fn = getattr(app_mod, "resolve_upload_post", resolve_upload_post) if app_mod else resolve_upload_post
    resolve_prof_fn = getattr(app_mod, "resolve_post_profile", resolve_post_profile) if app_mod else resolve_post_profile
    user_fn = getattr(app_mod, "_user_from_request", _user_from_request) if app_mod else _user_from_request
    rate_fn = getattr(app_mod, "_check_analytics_rate", _check_analytics_rate) if app_mod else _check_analytics_rate

    api_key, forced_profile = await resolve_up_fn(request, None)
    if not api_key:
        if billing_on:
            raise HTTPException(status_code=402, detail={
                "error": "no_plan",
                "message": "Social analytics needs an active plan.",
            })
        raise HTTPException(status_code=400, detail="Missing X-Upload-Post-Key header")
    if forced_profile:
        user = await user_fn(request)
        if user:
            rate_fn(user.id)
    return api_key, resolve_prof_fn(forced_profile, byok_profile)


async def _upload_post_get(api_key: str, url: str, params: dict):
    headers = {"Authorization": f"Apikey {api_key}"}
    async with httpx.AsyncClient(timeout=60.0) as client:
        resp = await client.get(url, headers=headers, params=params)
    if resp.status_code != 200:
        raise HTTPException(status_code=resp.status_code, detail=f"Vendor API Error: {resp.text}")
    return resp.json()


@router.get("/api/social/analytics")
async def social_profile_analytics(
    request: Request,
    platforms: str = "tiktok,instagram,youtube",
    user: Optional[str] = None,
):
    """Aggregated profile analytics: followers, views, engagement per platform."""
    app_mod = sys.modules.get("app")
    auth_fn = getattr(app_mod, "_social_analytics_auth", _social_analytics_auth) if app_mod else _social_analytics_auth
    get_fn = getattr(app_mod, "_upload_post_get", _upload_post_get) if app_mod else _upload_post_get
    api_key, profile = await auth_fn(request, user)
    return await get_fn(
        api_key,
        f"https://api.upload-post.com/api/analytics/{profile}",
        {"platforms": platforms},
    )


@router.get("/api/social/analytics/posts")
async def social_post_analytics(
    request: Request,
    platform: Optional[str] = None,
    limit: Optional[int] = None,
    cursor: Optional[str] = None,
    since: Optional[str] = None,
    until: Optional[str] = None,
    user: Optional[str] = None,
):
    """Per-post metrics for the profile's published posts (Upload-Post cache)."""
    app_mod = sys.modules.get("app")
    auth_fn = getattr(app_mod, "_social_analytics_auth", _social_analytics_auth) if app_mod else _social_analytics_auth
    get_fn = getattr(app_mod, "_upload_post_get", _upload_post_get) if app_mod else _upload_post_get
    api_key, profile = await auth_fn(request, user)
    params = {"user": profile}
    for key, value in (("platform", platform), ("limit", limit),
                       ("cursor", cursor), ("since", since), ("until", until)):
        if value is not None:
            params[key] = value
    return await get_fn(
        api_key,
        "https://api.upload-post.com/api/uploadposts/post-analytics/cached",
        params,
    )


_PERIOD_DAYS = {"last_day": 1, "last_week": 7, "last_month": 30,
                "last_3months": 90, "last_year": 365}


def _post_row_views(row: dict) -> float:
    metrics = row.get("post_metrics") or row.get("metrics") or row
    for key in ("views", "impressions", "plays"):
        value = metrics.get(key)
        if value is not None:
            try:
                return float(value)
            except (TypeError, ValueError):
                return 0.0
    return 0.0


@router.get("/api/social/analytics/impressions")
async def social_total_impressions(
    request: Request,
    period: Optional[str] = None,     # last_day | last_week | last_month | last_3months | last_year
    start_date: Optional[str] = None,  # YYYY-MM-DD
    end_date: Optional[str] = None,
    platform: Optional[str] = None,
    breakdown: Optional[bool] = None,
    user: Optional[str] = None,
):
    """Total impressions for the profile over a window."""
    app_mod = sys.modules.get("app")
    auth_fn = getattr(app_mod, "_social_analytics_auth", _social_analytics_auth) if app_mod else _social_analytics_auth
    get_fn = getattr(app_mod, "_upload_post_get", _upload_post_get) if app_mod else _upload_post_get
    api_key, profile = await auth_fn(request, user)

    days = _PERIOD_DAYS.get(period or "", 30)
    since = start_date or (datetime.now(timezone.utc) - timedelta(days=days)).strftime("%Y-%m-%d")
    params = {"user": profile, "since": since, "limit": 200}
    if end_date:
        params["until"] = end_date
    if platform:
        params["platform"] = platform

    total = 0.0
    per_platform: dict = {}
    for _page in range(5):
        data = await get_fn(
            api_key,
            "https://api.upload-post.com/api/uploadposts/post-analytics/cached",
            params,
        )
        rows = data.get("posts") or data.get("data") or data.get("items") or []
        for row in rows:
            if not isinstance(row, dict):
                continue
            views = _post_row_views(row)
            total += views
            name = row.get("platform")
            if name:
                per_platform[name] = per_platform.get(name, 0) + views
        cursor = data.get("next_cursor")
        if not cursor or not data.get("has_more"):
            break
        params["cursor"] = cursor

    result = {
        "profile_username": profile,
        "total_impressions": round(total),
        "per_platform": {k: round(v) for k, v in per_platform.items()},
    }
    return result


async def _scheduled_posts_for(api_key: str, profile: str) -> list:
    """The caller's pending scheduled posts."""
    app_mod = sys.modules.get("app")
    get_fn = getattr(app_mod, "_upload_post_get", _upload_post_get) if app_mod else _upload_post_get
    data = await get_fn(
        api_key, "https://api.upload-post.com/api/uploadposts/schedule", {})
    rows = data.get("scheduled_posts") or data.get("data") or []
    return [r for r in rows
            if isinstance(r, dict) and r.get("profile_username") == profile]


@router.get("/api/social/scheduled")
async def social_scheduled(request: Request, user: Optional[str] = None):
    """Pending scheduled posts, merging native local scheduler and vendor queue."""
    import services.social_scheduler as social_scheduler
    local_rows = social_scheduler.get_scheduled_posts()

    combined_rows = []
    for r in local_rows:
        combined_rows.append({
            "job_id": r.get("id"),
            "original_job_id": r.get("job_id"),
            "clip_index": r.get("clip_index", 0),
            "scheduled_date": r.get("scheduled_date"),
            "timezone": r.get("timezone", "UTC"),
            "platforms": r.get("platforms", []),
            "platform": r.get("platforms", ["tiktok"])[0] if r.get("platforms") else "tiktok",
            "title": r.get("title", ""),
            "caption": r.get("description", ""),
            "description": r.get("description", ""),
            "status": r.get("status", "pending"),
            "created_at": r.get("created_at"),
            "published_at": r.get("published_at"),
            "error": r.get("error"),
            "attempts": r.get("attempts", 0),
            "next_attempt_at": r.get("next_attempt_at"),
            "platform_results": r.get("platform_results", {}),
            "is_native": True,
        })

    app_mod = sys.modules.get("app")
    auth_fn = getattr(app_mod, "_social_analytics_auth", _social_analytics_auth) if app_mod else _social_analytics_auth
    sched_fn = getattr(app_mod, "_scheduled_posts_for", _scheduled_posts_for) if app_mod else _scheduled_posts_for

    try:
        api_key, profile = await auth_fn(request, user)
        if api_key:
            vendor_rows = await sched_fn(api_key, profile)
            for vr in vendor_rows:
                vr["is_native"] = False
                combined_rows.append(vr)
    except Exception:
        pass

    combined_rows.sort(key=lambda r: r.get("scheduled_date") or "")
    return {"profile_username": "local", "scheduled_posts": combined_rows}


@router.delete("/api/social/scheduled/{job_id}")
async def social_cancel_scheduled(job_id: str, request: Request, user: Optional[str] = None):
    """Cancel one pending scheduled post from local scheduler or vendor."""
    import services.social_scheduler as social_scheduler
    if social_scheduler.cancel_scheduled_post(job_id):
        return {"success": True, "job_id": job_id, "mode": "native"}

    app_mod = sys.modules.get("app")
    auth_fn = getattr(app_mod, "_social_analytics_auth", _social_analytics_auth) if app_mod else _social_analytics_auth
    sched_fn = getattr(app_mod, "_scheduled_posts_for", _scheduled_posts_for) if app_mod else _scheduled_posts_for

    try:
        api_key, profile = await auth_fn(request, user)
        rows = await sched_fn(api_key, profile)
        if any(r.get("job_id") == job_id for r in rows):
            headers = {"Authorization": f"Apikey {api_key}"}
            async with httpx.AsyncClient(timeout=30.0) as client:
                resp = await client.delete(
                    f"https://api.upload-post.com/api/uploadposts/schedule/{job_id}",
                    headers=headers)
            if resp.status_code in (200, 202, 204):
                return {"success": True, "job_id": job_id, "mode": "vendor"}
    except Exception:
        pass

    raise HTTPException(status_code=404, detail="Scheduled post not found")


# --- Direct Native Social Publishing & OAuth ---

class NativePublishRequest(BaseModel):
    job_id: str
    clip_index: int = 0
    title: Optional[str] = None
    description: Optional[str] = None
    platforms: List[str] = ["youtube"]
    privacy: Optional[str] = "public"


class NativeAppConfigRequest(BaseModel):
    client_id: str
    client_secret: str


class UpdateSocialStatsRequest(BaseModel):
    followers_count: Optional[int] = None
    published_count: Optional[int] = None
    engagement_rate: Optional[float] = None


@router.get("/api/social/native/accounts")
async def native_social_accounts():
    """List connected social accounts with their names, avatars, and status."""
    accounts = get_connected_accounts()
    for acc in accounts:
        if acc.get("connected") and not acc.get("avatar_url"):
            try:
                await sync_user_profile(acc.get("platform"))
            except Exception:
                pass
    return {"accounts": get_connected_accounts()}


@router.post("/api/social/native/sync/{platform}")
async def native_sync_profile(platform: str):
    """Sync live user profile from platform."""
    plat = platform.lower()
    updated = await sync_user_profile(plat)
    return {"status": "ok", "account": updated}


@router.post("/api/social/native/stats/{platform}")
async def native_update_stats(platform: str, req: UpdateSocialStatsRequest):
    """Update statistics (followers, published, engagement) for a connected account."""
    plat = platform.lower()
    tokens_store = _load_json(TOKENS_FILE)
    if plat not in tokens_store or not tokens_store[plat].get("connected"):
        raise HTTPException(status_code=404, detail="Connected account not found")
    if req.followers_count is not None:
        tokens_store[plat]["followers_count"] = req.followers_count
    if req.published_count is not None:
        tokens_store[plat]["published_count"] = req.published_count
    if req.engagement_rate is not None:
        tokens_store[plat]["engagement_rate"] = req.engagement_rate
    _save_json(TOKENS_FILE, tokens_store)
    return {"status": "ok", "account": tokens_store[plat]}


@router.get("/api/social/oauth/login/{platform}")
async def native_oauth_login(platform: str, request: Request, redirect_uri: Optional[str] = None):
    """Directly redirect the browser / popup to the provider's login authorization page."""
    plat = platform.lower()
    allowed_plats = ("youtube", "tiktok", "instagram", "facebook", "x", "linkedin", "pinterest", "bluesky")
    if plat not in allowed_plats:
        raise HTTPException(status_code=400, detail="Unsupported platform")

    rb = get_redirect_base()
    if rb:
        cb_uri = redirect_uri or f"{rb.rstrip('/')}/api/social/oauth/callback/{plat}"
    else:
        cb_uri = redirect_uri or f"{request.base_url}api/social/oauth/callback/{plat}"
    try:
        url = get_auth_url(plat, cb_uri)
        return RedirectResponse(url=url, status_code=307)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/api/social/oauth/url/{platform}")
async def native_oauth_url(platform: str, request: Request, redirect_uri: Optional[str] = None):
    """Generate the official OAuth authorization URL for popup login."""
    plat = platform.lower()
    allowed_plats = ("youtube", "tiktok", "instagram", "facebook", "x", "linkedin", "pinterest", "bluesky")
    if plat not in allowed_plats:
        raise HTTPException(status_code=400, detail="Unsupported platform")

    rb = get_redirect_base()
    if rb:
        cb_uri = redirect_uri or f"{rb.rstrip('/')}/api/social/oauth/callback/{plat}"
    else:
        cb_uri = redirect_uri or f"{request.base_url}api/social/oauth/callback/{plat}"
    try:
        url = get_auth_url(plat, cb_uri)
        return {"url": url, "platform": plat, "redirect_uri": cb_uri}
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/api/social/oauth/callback/{platform}")
async def native_oauth_callback(platform: str, request: Request, code: Optional[str] = None, error: Optional[str] = None):
    """Handle OAuth redirect callback from Google, TikTok, or Meta."""
    plat = platform.lower()
    if error:
        return HTMLResponse(
            content=f"""
            <!DOCTYPE html>
            <html>
            <head><title>Authentication Failed</title></head>
            <body style="font-family:sans-serif;text-align:center;padding:50px;">
                <h2 style="color:#ef4444;">Autentikasi {plat.capitalize()} Dibatalkan</h2>
                <p>{error}</p>
                <button onclick="window.close()" style="padding:10px 20px;cursor:pointer;">Tutup Jendela</button>
            </body>
            </html>
            """,
            status_code=400
        )

    if not code:
        raise HTTPException(status_code=400, detail="Missing authorization code")

    rb = get_redirect_base()
    if rb:
        cb_uri = f"{rb.rstrip('/')}/api/social/oauth/callback/{plat}"
    else:
        cb_uri = str(request.url).split('?')[0].replace("127.0.0.1", "localhost")
    try:
        acc_data = await exchange_code_for_token(plat, code, cb_uri)
        acc_name = acc_data.get("name", plat.capitalize())
        return HTMLResponse(
            content=f"""
            <!DOCTYPE html>
            <html>
            <head><title>Authentication Successful</title></head>
            <body style="font-family:sans-serif;text-align:center;padding:50px;background:#f8fafc;">
                <div style="max-width:400px;margin:auto;padding:30px;background:white;border-radius:16px;box-shadow:0 10px 30px rgba(0,0,0,0.08);">
                    <div style="font-size:48px;margin-bottom:12px;">✅</div>
                    <h2 style="margin:0 0 8px;color:#0f172a;">{plat.capitalize()} Terhubung!</h2>
                    <p style="color:#64748b;font-size:14px;margin-bottom:24px;">Akun <b>{acc_name}</b> berhasil disambungkan ke ShortsCraft.</p>
                    <p style="color:#0284c7;font-size:13px;">Menutup jendela otomatis...</p>
                </div>
                <script>
                    if (window.opener) {{
                        window.opener.postMessage({{ type: 'oauth_success', platform: '{plat}' }}, '*');
                    }}
                    setTimeout(() => {{ window.close(); }}, 1200);
                </script>
            </body>
            </html>
            """
        )
    except Exception as e:
        return HTMLResponse(
            content=f"""
            <!DOCTYPE html>
            <html>
            <head><title>Authentication Error</title></head>
            <body style="font-family:sans-serif;text-align:center;padding:50px;">
                <h2 style="color:#ef4444;">Gagal Menyambungkan Akun</h2>
                <p style="color:#64748b;">{str(e)}</p>
                <button onclick="window.close()" style="padding:8px 16px;cursor:pointer;">Tutup</button>
            </body>
            </html>
            """,
            status_code=500
        )


@router.post("/api/social/native/disconnect/{platform}")
async def native_social_disconnect(platform: str):
    """Disconnect and clear credentials for a platform."""
    plat = platform.lower()
    success = disconnect_account(plat)
    return {"success": success, "platform": plat}


@router.get("/api/social/native/config/{platform}")
async def native_social_get_config(platform: str):
    """Get configured client_id (masked secret) for developer app."""
    plat = platform.lower()
    creds = get_app_credentials(plat)
    has_secret = bool(creds.get("client_secret"))
    return {
        "platform": plat,
        "client_id": creds.get("client_id", ""),
        "has_secret": has_secret,
    }


@router.post("/api/social/native/config/{platform}")
async def native_social_save_config(platform: str, req: NativeAppConfigRequest):
    """Save developer client_id and client_secret for native OAuth."""
    plat = platform.lower()
    save_app_credentials(plat, {"client_id": req.client_id, "client_secret": req.client_secret})
    return {"success": True, "platform": plat}


@router.post("/api/social/native/publish")
async def native_social_publish(
    req: NativePublishRequest,
    request: Request,
    job_guard: JobOwnerGuard = Depends(get_current_job_owner),
):
    """Publish a processed clip directly to native social media platforms."""
    app_mod = sys.modules.get("app")
    out_dir = getattr(app_mod, "OUTPUT_DIR", OUTPUT_DIR) if app_mod else OUTPUT_DIR

    job = await _resolve_guard(request, job_guard).require_restored_job(req.job_id)
    if 'result' not in job or 'clips' not in job['result']:
        raise HTTPException(status_code=400, detail="Job result not available")

    try:
        clip = job['result']['clips'][req.clip_index]
        filename = clip['video_url'].split('/')[-1]
        file_path = os.path.join(out_dir, req.job_id, filename)

        if not os.path.exists(file_path):
            raise HTTPException(status_code=404, detail=f"Video file not found: {file_path}")

        final_title = req.title or clip.get('title', 'Viral Short')
        final_description = req.description or clip.get('video_description_for_instagram') or clip.get('video_description_for_tiktok') or "Check this out!"

        res = await publish_clip_native(
            video_path=file_path,
            title=final_title,
            description=final_description,
            platforms=req.platforms,
            privacy=req.privacy or "public"
        )
        return res
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
