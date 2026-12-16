import os
import sys
import asyncio

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

from contextlib import asynccontextmanager
from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

load_dotenv()

for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        try:
            _stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

from core.config import (
    UPLOAD_DIR,
    OUTPUT_DIR,
    MAX_CONCURRENT_JOBS,
    MAX_FILE_SIZE_MB,
    TIKTOK_POST_MODE,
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
    require_managed_entitlement,
    reserve_managed_action,
    _strip_burned_captions,
    _archive_clip_edit_bg,
    _ensure_job_files,
)
from core.state import (
    job_queue,
    _job_seq,
    jobs,
    thumbnail_sessions,
    publish_jobs,
    concurrency_semaphore,
    enqueue_job as _enqueue_job,
    is_stopping,
    set_stopping,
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

from routers.health import (
    router as health_router,
    health,
    health_deep,
    health_ready,
    get_config,
)
from schemas.subtitles import (
    CaptionWordIn,
    SubtitleRequest,
    RemoveSubtitlesRequest,
)
from routers.subtitles import (
    router as subtitles_router,
    _subtitle_preview_transcript,
    preview_dynamic_subtitles,
    add_subtitles,
    remove_subtitles,
)
from routers.projects import (
    router as projects_router,
    _get_project_timestamp,
    _get_or_create_thumbnail,
    _get_or_create_landscape_cover,
    get_history,
    get_projects,
    restore_project,
)
from routers.jobs import (
    router as jobs_router,
    THUMBNAILS_DIR,
    _probe_times,
    PROBES_PER_HOUR,
    _last_quota_email,
    _QUOTA_EMAIL_COOLDOWN,
    _maybe_send_quota_email,
    _check_probe_rate,
    reserve_process_minutes,
    _relocate_root_job_artifacts,
    _canonical_clip_file,
    _strip_burned_hook,
    _reapply_captions,
    _recover_jobs_from_disk,
    _RESUME_FILE,
    MAX_RESUME_ATTEMPTS,
    INSTANCE_ID,
    _INSTANCE_MARKER,
    HEARTBEAT_EVERY,
    HEARTBEAT_STALE_AFTER,
    RESUME_SCAN_INTERVAL,
    HANDOVER_CHECK_INTERVAL,
    DRAIN_TIMEOUT_SECONDS,
    PROXY_DRAIN_SECONDS,
    HARD_EXIT_SECONDS,
    _draining,
    _stopping,
    _running_jobs,
    _manifest_path,
    _read_manifest,
    _touch_manifest,
    _manifest_busy_elsewhere,
    _write_instance_marker,
    _read_instance_marker,
    _begin_drain,
    _check_instance_marker,
    _drain_then_exit,
    _hard_exit,
    _install_drain_signal_handler,
    _write_resume_manifest,
    _clear_resume_manifest,
    _handover_watch,
    _resume_scan,
    _resume_interrupted_jobs,
    _dir_size,
    _enforce_uploads_size_cap,
    _enforce_output_size_cap,
    _sweep_retained_sources,
    cleanup_jobs,
    process_queue,
    _proxy_month,
    PROXY_ALERT_GB,
    _job_source_url,
    _track_proxy_usage,
    run_job_wrapper,
    _archive_managed_job,
    _notify_clips_ready,
    _notify_clip_activity,
    _ERROR_MARKERS,
    _job_error_text,
    _record_job_alert,
    _track_job_outcome,
    WEBHOOK_TIMEOUT,
    WEBHOOK_RETRY_DELAYS,
    _sign_webhook,
    _webhook_clip_entries,
    _deliver_webhook,
    _notify_job_webhook,
    _settle_reservation,
    _owned_by,
    _safe_under,
    _rm_under,
    _purge_local_jobs_for_user,
    ProcessRequest,
    _CREDENTIAL_URL_RE,
    _scrub_secrets,
    _TRACKING_STRATEGIES,
    _tracking_box,
    _parse_tracking_payload,
    _SENSITIVE_LOG_RE,
    _visible_logs,
    enqueue_output,
    run_job,
    _probe_youtube_quality,
    _media_duration_seconds,
    _reject_short_source,
    LAYOUT_ENV,
    LAYOUT_IMPLIES,
    pending_uploads,
    UPLOAD_TTL_SECONDS,
    _upload_url_base,
    _sweep_pending_uploads,
    _take_pending_upload,
    create_upload,
    put_upload,
    delete_upload,
    layout_env,
    process_endpoint,
    _job_view_from_disk,
    _presented_status,
    _locate_source,
    get_status,
    get_tracking_status,
    cancel_job,
    _preview_tracking_locks,
    _preview_tracking_states,
    _track_source_frame,
    get_source_frame_tracking,
    SOURCE_URL_TTL_SECONDS,
    _source_signature,
    _job_record,
    _signed_source_url,
    get_source_url,
    get_source_video,
    _restore_locks,
    _JOB_ID_RE,
    _restore_job_files,
    _restore_for_public_path,
    download_all_clips,
)
from routers.clips import (
    router as clips_router,
    LLMTestRequest,
    test_llm_endpoint,
    CaptionGenerateRequest,
    _extract_clip_transcript,
    _build_fallback_caption,
    _trim_caption_to_limit,
    generate_caption_endpoint,
    EditRequest,
    edit_clip,
    get_clip_transcript,
    _source_duration_seconds,
    _clip_recipe_parts,
    get_clip_edl,
    RerenderSegment,
    RerenderRequest,
    _FRAMING_STRATEGIES,
    _rerender_locks,
    _scenes_locks,
    rerender_clip,
    _rerender_locked,
    _clip_scene_workfile,
    get_clip_scenes,
    ReframeRequest,
    reframe_clip,
    _reframe_locked,
    REMOTION_RENDERER_URL,
    proxy_render,
    proxy_render_status,
    EffectsGenerateRequest,
    generate_effects_config,
    HookRequest,
    add_hook,
    TranslateRequest,
    get_languages,
    translate_clip,
)
from routers.social import (
    router as social_router,
    resolve_upload_post,
    resolve_post_profile,
    SocialPostRequest,
    post_to_socials,
    get_social_user,
    _analytics_times,
    ANALYTICS_PER_HOUR,
    _check_analytics_rate,
    _social_analytics_auth,
    _upload_post_get,
    social_profile_analytics,
    social_post_analytics,
    _PERIOD_DAYS,
    _post_row_views,
    social_total_impressions,
    _scheduled_posts_for,
    social_scheduled,
    social_cancel_scheduled,
    NativePublishRequest,
    NativeAppConfigRequest,
    UpdateSocialStatsRequest,
    native_social_accounts,
    native_sync_profile,
    native_update_stats,
    native_oauth_login,
    native_oauth_url,
    native_oauth_callback,
    native_social_disconnect,
    native_social_get_config,
    native_social_save_config,
    native_social_publish,
)
from routers.thumbnails import (
    router as thumbnails_router,
    thumbnail_upload,
    thumbnail_analyze,
    ThumbnailTitlesRequest,
    thumbnail_titles,
    thumbnail_generate,
    thumbnail_frames,
    ThumbnailDescribeRequest,
    thumbnail_describe,
    thumbnail_publish,
    thumbnail_publish_status,
)
from routers.explainer import router as explainer_router
from routers.saasshorts import (
    router as saasshorts_router,
    saas_jobs,
    _html_esc,
    SaaSAnalyzeRequest,
    saasshorts_analyze,
    SaaSActorRequest,
    saasshorts_actor_upload,
    saasshorts_actor_options,
    saasshorts_video_gallery,
    SaaSPostRequest,
    saasshorts_post_to_socials,
    gallery_html_page,
    video_html_page,
    saasshorts_actor_gallery,
    SaaSGenerateRequest,
    saasshorts_generate,
    run_saasshorts_job,
    saasshorts_status,
    saasshorts_voices,
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    _recover_jobs_from_disk()
    _resumed_reservation_ids = _resume_interrupted_jobs()
    _write_instance_marker()
    _install_drain_signal_handler()
    asyncio.create_task(_handover_watch())
    asyncio.create_task(_resume_scan())
    asyncio.create_task(process_queue())
    asyncio.create_task(cleanup_jobs())
    try:
        from social_scheduler import start_social_scheduler_loop
        asyncio.create_task(start_social_scheduler_loop())
    except Exception as _sched_err:
        print(f"⚠️  Could not start social scheduler: {_sched_err}")
    if BILLING_ENABLED:
        await cloud.setup_async(app, keep_reservation_ids=_resumed_reservation_ids)
        cloud.account.register_local_purge(_purge_local_jobs_for_user)
        asyncio.create_task(_alerts.proxy_watch_loop())
    if AUTH_ENABLED and not BILLING_ENABLED:
        from cloud import database
        await database.init_engine()
    yield


app = FastAPI(lifespan=lifespan)

if BILLING_ENABLED:
    cloud.setup_sync(app)
elif AUTH_ENABLED:
    cloud.setup_auth(app)

import mcp.server as _mcp_server
app.include_router(_mcp_server.router)

import routers.hypit as hypit_router
app.include_router(hypit_router.router)

import routers.agent_hook as agent_hook_router
app.include_router(agent_hook_router.router)

app.include_router(health_router)
app.include_router(subtitles_router)
app.include_router(projects_router)
app.include_router(jobs_router)
app.include_router(clips_router)
app.include_router(social_router)
app.include_router(thumbnails_router)
app.include_router(saasshorts_router)
app.include_router(explainer_router)

_default_origins = [
    "http://localhost:5173",
    "http://localhost:5175",
    "http://localhost:8001",
    "http://127.0.0.1:5173",
    "http://127.0.0.1:5175",
    "http://127.0.0.1:8001",
]
_self_host_origins = os.environ.get("ALLOWED_ORIGINS", "").strip()
if _self_host_origins:
    _self_host_origins = [o.strip() for o in _self_host_origins.split(",") if o.strip()]
else:
    _self_host_origins = _default_origins

app.add_middleware(
    CORSMiddleware,
    allow_origins=cloud.settings.allowed_origins if AUTH_ENABLED else _self_host_origins,
    allow_origin_regex=r"https://.*\.workers\.dev|https://.*\.trycloudflare\.com|https://.*shortscraft\.app|http://localhost:\d+|http://127\.0\.0\.1:\d+",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Length", "Content-Range", "Accept-Ranges"],
)

from services.restoring_static import RestoringStaticFiles
app.mount(
    "/videos",
    RestoringStaticFiles(
        directory=OUTPUT_DIR,
        restorer=lambda job_id: _restore_for_public_path(job_id),
    ),
    name="videos",
)

os.makedirs(THUMBNAILS_DIR, exist_ok=True)
app.mount("/thumbnails", StaticFiles(directory=THUMBNAILS_DIR), name="thumbnails")
