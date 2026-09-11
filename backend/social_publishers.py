"""Direct Native Social Media Publishers for YouTube, TikTok, and Instagram (Opus Clip Style).

Directly uploads finished clips to official developer APIs using stored native OAuth tokens.
"""

import os
import asyncio
from pathlib import Path
from typing import Any, Dict, List, Optional
import httpx

try:
    from .social_oauth import get_valid_token, _load_json, TOKENS_FILE
except (ImportError, ValueError):
    from social_oauth import get_valid_token, _load_json, TOKENS_FILE


async def publish_to_youtube(
    video_path: str,
    title: str,
    description: str,
    privacy: str = "public"
) -> Dict[str, Any]:
    """Upload video directly to YouTube as a Short via YouTube Data API v3 resumable protocol."""
    token = await get_valid_token("youtube")
    if not token:
        return {"platform": "youtube", "success": False, "error": "Akun YouTube belum terhubung via OAuth."}

    path = Path(video_path)
    if not path.exists():
        return {"platform": "youtube", "success": False, "error": f"File video tidak ditemukan: {video_path}"}

    file_size = path.stat().st_size

    # Ensure Shorts tag in description
    clean_desc = description.strip()
    if "#Shorts" not in clean_desc and "#shorts" not in clean_desc:
        clean_desc = f"{clean_desc}\n\n#Shorts"

    metadata = {
        "snippet": {
            "title": title[:100] if title else "Viral Short",
            "description": clean_desc,
            "tags": ["Shorts", "ShortsCraft", "ViralShorts"],
            "categoryId": "22",
        },
        "status": {
            "privacyStatus": privacy if privacy in ["public", "unlisted", "private"] else "public",
            "selfDeclaredMadeForKids": False,
        },
    }

    async with httpx.AsyncClient(timeout=180.0) as client:
        # Step 1: Initiate resumable upload session
        init_url = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status"
        headers = {
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json; charset=UTF-8",
            "X-Upload-Content-Type": "video/mp4",
            "X-Upload-Content-Length": str(file_size),
        }
        init_resp = await client.post(init_url, headers=headers, json=metadata)
        if init_resp.status_code not in (200, 201):
            return {
                "platform": "youtube",
                "success": False,
                "error": f"Gagal inisialisasi sesi upload YouTube: {init_resp.text}",
            }

        upload_url = init_resp.headers.get("Location")
        if not upload_url:
            return {"platform": "youtube", "success": False, "error": "Location header tidak ditemukan dari Google."}

        # Step 2: Upload the video file binary
        with open(path, "rb") as f:
            file_bytes = f.read()

        upload_headers = {
            "Authorization": f"Bearer {token}",
            "Content-Type": "video/mp4",
            "Content-Length": str(file_size),
        }
        upload_resp = await client.put(upload_url, headers=upload_headers, content=file_bytes)
        if upload_resp.status_code not in (200, 201):
            return {
                "platform": "youtube",
                "success": False,
                "error": f"Upload video gagal: {upload_resp.text}",
            }

        res_data = upload_resp.json()
        video_id = res_data.get("id")
        return {
            "platform": "youtube",
            "success": True,
            "video_id": video_id,
            "url": f"https://youtube.com/shorts/{video_id}" if video_id else "",
            "message": "Berhasil dipublikasikan ke YouTube Shorts!",
        }


async def publish_to_tiktok(
    video_path: str,
    title: str,
    description: str,
) -> Dict[str, Any]:
    """Upload video directly to TikTok via Content Posting API v2."""
    token = await get_valid_token("tiktok")
    if not token:
        return {"platform": "tiktok", "success": False, "error": "Akun TikTok belum terhubung via OAuth."}

    path = Path(video_path)
    if not path.exists():
        return {"platform": "tiktok", "success": False, "error": f"File video tidak ditemukan: {video_path}"}

    file_size = path.stat().st_size
    post_title = (description or title or "Viral Short")[:150]

    init_payload = {
        "post_info": {
            "title": post_title,
            "privacy_level": "PUBLIC_TO_EVERYONE",
            "disable_duet": False,
            "disable_comment": False,
            "disable_stitch": False,
            "video_cover_timestamp_ms": 1000,
        },
        "source_info": {
            "source": "FILE_UPLOAD",
            "video_size": file_size,
            "chunk_size": file_size,
            "total_chunk_count": 1,
        },
    }

    async with httpx.AsyncClient(timeout=180.0) as client:
        # Step 1: Initialize post
        init_url = "https://open.tiktokapis.com/v2/post/publish/video/init/"
        headers = {
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json; charset=UTF-8",
        }
        init_resp = await client.post(init_url, headers=headers, json=init_payload)
        if init_resp.status_code not in (200, 201):
            return {"platform": "tiktok", "success": False, "error": f"TikTok init gagal: {init_resp.text}"}

        data = init_resp.json().get("data", {})
        publish_id = data.get("publish_id")
        upload_url = data.get("upload_url")

        if not upload_url:
            return {"platform": "tiktok", "success": False, "error": f"TikTok tidak mengembalikan upload_url: {init_resp.text}"}

        # Step 2: Put video chunks to upload_url
        with open(path, "rb") as f:
            file_bytes = f.read()

        chunk_headers = {
            "Content-Type": "video/mp4",
            "Content-Range": f"bytes 0-{file_size - 1}/{file_size}",
        }
        put_resp = await client.put(upload_url, headers=chunk_headers, content=file_bytes)
        if put_resp.status_code not in (200, 201, 206):
            return {"platform": "tiktok", "success": False, "error": f"Upload chunk TikTok gagal: {put_resp.text}"}

        return {
            "platform": "tiktok",
            "success": True,
            "publish_id": publish_id,
            "message": "Berhasil dikirim ke TikTok!",
        }


async def publish_to_instagram(
    video_path: str,
    title: str,
    description: str,
) -> Dict[str, Any]:
    """Upload video directly to Instagram Reels via Meta Graph API."""
    token = await get_valid_token("instagram")
    tokens_store = _load_json(TOKENS_FILE)
    ig_acc = tokens_store.get("instagram", {})
    ig_user_id = ig_acc.get("ig_user_id")

    if not token or not ig_user_id:
        return {
            "platform": "instagram",
            "success": False,
            "error": "Akun Instagram Business/Creator belum terhubung via OAuth.",
        }

    path = Path(video_path)
    if not path.exists():
        return {"platform": "instagram", "success": False, "error": f"File video tidak ditemukan: {video_path}"}

    file_size = path.stat().st_size
    caption = description or title or "Viral Short"

    async with httpx.AsyncClient(timeout=180.0) as client:
        # Step 1: Initialize Resumable Container
        init_url = f"https://graph.facebook.com/v19.0/{ig_user_id}/media"
        params = {
            "media_type": "REELS",
            "upload_type": "resumable",
            "caption": caption,
            "access_token": token,
        }
        init_resp = await client.post(init_url, params=params)
        if init_resp.status_code != 200:
            return {"platform": "instagram", "success": False, "error": f"Instagram container gagal: {init_resp.text}"}

        init_data = init_resp.json()
        container_id = init_data.get("id")
        upload_uri = init_data.get("uri")

        if not upload_uri or not container_id:
            return {"platform": "instagram", "success": False, "error": "Upload URI tidak ditemukan dari Meta."}

        # Step 2: Upload binary bytes
        with open(path, "rb") as f:
            file_bytes = f.read()

        upload_headers = {
            "Authorization": f"OAuth {token}",
            "offset": "0",
            "file_size": str(file_size),
        }
        upload_resp = await client.post(upload_uri, headers=upload_headers, content=file_bytes)
        if upload_resp.status_code != 200:
            return {"platform": "instagram", "success": False, "error": f"Instagram upload binary gagal: {upload_resp.text}"}

        # Wait 3s for Meta video container processing
        await asyncio.sleep(3)

        # Step 3: Publish Container
        pub_url = f"https://graph.facebook.com/v19.0/{ig_user_id}/media_publish"
        pub_resp = await client.post(pub_url, params={"creation_id": container_id, "access_token": token})
        if pub_resp.status_code != 200:
            return {"platform": "instagram", "success": False, "error": f"Instagram publish gagal: {pub_resp.text}"}

        media_id = pub_resp.json().get("id")
        return {
            "platform": "instagram",
            "success": True,
            "media_id": media_id,
            "message": "Berhasil dipublikasikan ke Instagram Reels!",
        }


async def publish_clip_native(
    video_path: str,
    title: str,
    description: str,
    platforms: List[str],
    privacy: str = "public"
) -> Dict[str, Any]:
    """Execute native publish to all selected platforms."""
    results = {}
    for p in platforms:
        plat = p.lower()
        if plat == "youtube":
            res = await publish_to_youtube(video_path, title, description, privacy)
            results["youtube"] = res
        elif plat == "tiktok":
            res = await publish_to_tiktok(video_path, title, description)
            results["tiktok"] = res
        elif plat == "instagram":
            res = await publish_to_instagram(video_path, title, description)
            results["instagram"] = res

    all_success = all(r.get("success") for r in results.values()) if results else False
    return {
        "success": all_success,
        "results": results,
    }

