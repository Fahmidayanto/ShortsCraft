"""Direct Native OAuth 2.0 Engine for YouTube, TikTok, and Instagram (Opus Clip Style).

Manages OAuth connection links, code exchange, token persistence, and automatic
token refreshing without third-party proxy gateways.
"""

import base64
import hashlib
import json
import os
import secrets
import time
import urllib.parse
from pathlib import Path
from typing import Any, Dict, List, Optional
import httpx
try:
    from dotenv import load_dotenv
    load_dotenv()
    _backend_env = Path(__file__).resolve().parent / ".env"
    if _backend_env.exists():
        load_dotenv(_backend_env, override=True)
except Exception:
    pass

DATA_DIR = Path(__file__).resolve().parent / "data"
TOKENS_FILE = DATA_DIR / "social_tokens.json"
CONFIG_FILE = DATA_DIR / "social_apps.json"
PKCE_FILE = DATA_DIR / "social_pkce.json"

DATA_DIR.mkdir(parents=True, exist_ok=True)


def generate_pkce(platform: str = "tiktok") -> tuple[str, str]:
    """Generate code_verifier and code_challenge (S256) for PKCE OAuth."""
    code_verifier = secrets.token_urlsafe(64)
    digest = hashlib.sha256(code_verifier.encode("utf-8")).digest()
    code_challenge = base64.urlsafe_b64encode(digest).decode("utf-8").rstrip("=")

    pkce_store = _load_json(PKCE_FILE)
    pkce_store[platform] = {
        "code_verifier": code_verifier,
        "created_at": time.time(),
    }
    _save_json(PKCE_FILE, pkce_store)
    return code_verifier, code_challenge


def get_pkce_verifier(platform: str = "tiktok") -> Optional[str]:
    pkce_store = _load_json(PKCE_FILE)
    return pkce_store.get(platform, {}).get("code_verifier")


def _load_json(file_path: Path) -> Dict[str, Any]:
    if not file_path.exists():
        return {}
    try:
        with open(file_path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def _save_json(file_path: Path, data: Dict[str, Any]) -> None:
    temp_path = file_path.with_suffix(".tmp")
    with open(temp_path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    temp_path.replace(file_path)


def get_redirect_base() -> Optional[str]:
    cfg = _load_json(CONFIG_FILE)
    return cfg.get("redirect_base") or os.environ.get("PUBLIC_URL")


def get_app_credentials(platform: str) -> Dict[str, str]:
    """Load client_id/key and client_secret from file or environment variables."""
    cfg = _load_json(CONFIG_FILE)
    plat_cfg = cfg.get(platform, {})

    if platform == "youtube":
        return {
            "client_id": os.environ.get("GOOGLE_CLIENT_ID") or plat_cfg.get("client_id", ""),
            "client_secret": os.environ.get("GOOGLE_CLIENT_SECRET") or plat_cfg.get("client_secret", ""),
        }
    elif platform == "tiktok":
        return {
            "client_id": os.environ.get("TIKTOK_CLIENT_KEY") or plat_cfg.get("client_key") or plat_cfg.get("client_id", ""),
            "client_secret": os.environ.get("TIKTOK_CLIENT_SECRET") or plat_cfg.get("client_secret", ""),
        }
    elif platform == "instagram":
        return {
            "client_id": os.environ.get("META_APP_ID") or plat_cfg.get("app_id") or plat_cfg.get("client_id", ""),
            "client_secret": os.environ.get("META_APP_SECRET") or plat_cfg.get("app_secret", ""),
        }
    elif platform == "facebook":
        return {
            "client_id": os.environ.get("META_APP_ID") or plat_cfg.get("app_id") or plat_cfg.get("client_id", ""),
            "client_secret": os.environ.get("META_APP_SECRET") or plat_cfg.get("app_secret", ""),
        }
    elif platform == "x":
        return {
            "client_id": os.environ.get("X_CLIENT_ID") or plat_cfg.get("client_id", ""),
            "client_secret": os.environ.get("X_CLIENT_SECRET") or plat_cfg.get("client_secret", ""),
        }
    return {}


def save_app_credentials(platform: str, creds: Dict[str, str]) -> None:
    cfg = _load_json(CONFIG_FILE)
    client_val = creds.get("client_id") or creds.get("client_key") or creds.get("app_id") or ""
    secret_val = creds.get("client_secret") or creds.get("app_secret") or ""
    cfg[platform] = {
        "client_id": client_val,
        "client_key": client_val,
        "app_id": client_val,
        "client_secret": secret_val,
    }
    _save_json(CONFIG_FILE, cfg)


def get_auth_url(platform: str, redirect_uri: str) -> str:
    """Generate the official OAuth or direct platform login URL (Opus Clip style)."""
    creds = get_app_credentials(platform)
    client_id = creds.get("client_id")

    if platform == "youtube":
        if not client_id:
            return "https://accounts.google.com/signin/v2/identifier?service=youtube"
        scopes = [
            "https://www.googleapis.com/auth/youtube.upload",
            "https://www.googleapis.com/auth/youtube.readonly",
            "https://www.googleapis.com/auth/userinfo.profile",
        ]
        params = {
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": " ".join(scopes),
            "access_type": "offline",
            "prompt": "consent",
            "include_granted_scopes": "true",
        }
        return f"https://accounts.google.com/o/oauth2/v2/auth?{urllib.parse.urlencode(params)}"

    elif platform == "tiktok":
        if not client_id:
            return "https://www.tiktok.com/login"
        scopes = ["user.info.basic", "video.upload"]
        rb = get_redirect_base()
        if rb:
            cb_uri = f"{rb.rstrip('/')}/api/social/oauth/callback/tiktok"
        else:
            cb_uri = redirect_uri.replace("127.0.0.1", "localhost")
        params = {
            "client_key": client_id,
            "scope": ",".join(scopes),
            "response_type": "code",
            "redirect_uri": cb_uri,
            "state": "shortscraft_tiktok_auth",
        }
        return f"https://www.tiktok.com/v2/auth/authorize/?{urllib.parse.urlencode(params)}"

    elif platform == "instagram":
        if not client_id:
            # Direct official Instagram login with force_authentication (identical to Opus Clip screenshot)
            return "https://www.instagram.com/accounts/login/?force_authentication=1&enable_fb_login=1"
        scopes = [
            "instagram_basic",
            "instagram_content_publish",
            "pages_show_list",
            "pages_read_engagement",
        ]
        params = {
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "scope": ",".join(scopes),
            "response_type": "code",
        }
        return f"https://www.facebook.com/v19.0/dialog/oauth?{urllib.parse.urlencode(params)}"

    elif platform == "facebook":
        if not client_id:
            return "https://www.facebook.com/login.php"
        scopes = ["public_profile", "pages_show_list", "pages_manage_posts"]
        params = {
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "scope": ",".join(scopes),
            "response_type": "code",
        }
        return f"https://www.facebook.com/v19.0/dialog/oauth?{urllib.parse.urlencode(params)}"

    elif platform == "x":
        if not client_id:
            return "https://twitter.com/i/flow/login"
        _, code_challenge = generate_pkce("x")
        scopes = ["tweet.read", "tweet.write", "users.read", "offline.access"]
        params = {
            "response_type": "code",
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "scope": " ".join(scopes),
            "state": "shortscraft_x_auth",
            "code_challenge": code_challenge,
            "code_challenge_method": "S256",
        }
        return f"https://twitter.com/i/oauth2/authorize?{urllib.parse.urlencode(params)}"
    elif platform == "linkedin":
        return "https://www.linkedin.com/login"
    elif platform == "pinterest":
        return "https://www.pinterest.com/login/"
    elif platform == "bluesky":
        return "https://bsky.app/"

    raise ValueError(f"Platform tidak didukung: {platform}")


async def exchange_code_for_token(platform: str, code: str, redirect_uri: str) -> Dict[str, Any]:
    """Exchange authorization code for access & refresh tokens and retrieve user profile."""
    creds = get_app_credentials(platform)
    client_id = creds.get("client_id")
    client_secret = creds.get("client_secret")

    tokens_store = _load_json(TOKENS_FILE)

    async with httpx.AsyncClient(timeout=30.0) as client:
        if platform == "youtube":
            token_url = "https://oauth2.googleapis.com/token"
            data = {
                "code": code,
                "client_id": client_id,
                "client_secret": client_secret,
                "redirect_uri": redirect_uri,
                "grant_type": "authorization_code",
            }
            resp = await client.post(token_url, data=data)
            resp.raise_for_status()
            t_data = resp.json()

            access_token = t_data.get("access_token")
            refresh_token = t_data.get("refresh_token")
            expires_in = t_data.get("expires_in", 3600)

            # Fetch YouTube Channel Info
            ch_resp = await client.get(
                "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
                headers={"Authorization": f"Bearer {access_token}"},
            )
            name = "YouTube Channel"
            avatar = ""
            channel_id = ""
            if ch_resp.status_code == 200:
                ch_items = ch_resp.json().get("items", [])
                if ch_items:
                    snippet = ch_items[0].get("snippet", {})
                    channel_id = ch_items[0].get("id", "")
                    name = snippet.get("title", name)
                    avatar = snippet.get("thumbnails", {}).get("default", {}).get("url", "")

            account_data = {
                "connected": True,
                "platform": "youtube",
                "name": name,
                "channel_id": channel_id,
                "avatar_url": avatar,
                "access_token": access_token,
                "refresh_token": refresh_token or tokens_store.get("youtube", {}).get("refresh_token"),
                "expires_at": time.time() + expires_in,
                "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ"),
            }
            tokens_store["youtube"] = account_data
            _save_json(TOKENS_FILE, tokens_store)
            return account_data

        elif platform == "tiktok":
            token_url = "https://open.tiktokapis.com/v2/oauth/token/"
            headers = {"Content-Type": "application/x-www-form-urlencoded"}
            rb = get_redirect_base()
            effective_redirect = f"{rb.rstrip('/')}/api/social/oauth/callback/tiktok" if rb else redirect_uri
            data = {
                "client_key": client_id,
                "client_secret": client_secret,
                "code": code,
                "grant_type": "authorization_code",
                "redirect_uri": effective_redirect,
            }
            resp = await client.post(token_url, headers=headers, data=data)
            resp.raise_for_status()
            t_data = resp.json()

            access_token = t_data.get("access_token") or t_data.get("data", {}).get("access_token")
            refresh_token = t_data.get("refresh_token") or t_data.get("data", {}).get("refresh_token")
            open_id = t_data.get("open_id") or t_data.get("data", {}).get("open_id")
            expires_in = t_data.get("expires_in") or t_data.get("data", {}).get("expires_in", 86400)

            if not access_token:
                err_msg = t_data.get("error_description") or t_data.get("message") or (t_data.get("error") if isinstance(t_data.get("error"), str) else t_data.get("error", {}).get("message")) or str(t_data)
                raise ValueError(f"TikTok token exchange failed: {err_msg}")

            # Fetch user info with high-res avatar (TikTok v2 allowed fields)
            fields = "open_id,union_id,avatar_url,avatar_url_100,avatar_large_url,display_name"
            u_resp = await client.get(
                f"https://open.tiktokapis.com/v2/user/info/?fields={fields}",
                headers={"Authorization": f"Bearer {access_token}"},
            )
            name = "TikTok Creator"
            display_name = ""
            username = ""
            avatar = ""
            if u_resp.status_code == 200:
                u_info = u_resp.json().get("data", {}).get("user", {})
                display_name = u_info.get("display_name", "")
                username = u_info.get("username") or display_name
                name = display_name or username or name
                avatar = u_info.get("avatar_large_url") or u_info.get("avatar_url_100") or u_info.get("avatar_url") or ""

            account_data = {
                "connected": True,
                "platform": "tiktok",
                "name": name,
                "username": username or display_name or name,
                "display_name": display_name,
                "open_id": open_id,
                "avatar_url": avatar,
                "access_token": access_token,
                "refresh_token": refresh_token or tokens_store.get("tiktok", {}).get("refresh_token"),
                "expires_at": time.time() + int(expires_in),
                "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ"),
            }
            tokens_store["tiktok"] = account_data
            _save_json(TOKENS_FILE, tokens_store)
            return account_data

        elif platform == "instagram":
            # 1. Exchange short-lived token
            token_url = "https://graph.facebook.com/v19.0/oauth/access_token"
            params = {
                "client_id": client_id,
                "client_secret": client_secret,
                "redirect_uri": redirect_uri,
                "code": code,
            }
            resp = await client.get(token_url, params=params)
            resp.raise_for_status()
            short_token = resp.json().get("access_token")

            # 2. Exchange for long-lived 60-day token
            ll_resp = await client.get(
                "https://graph.facebook.com/v19.0/oauth/access_token",
                params={
                    "grant_type": "fb_exchange_token",
                    "client_id": client_id,
                    "client_secret": client_secret,
                    "fb_exchange_token": short_token,
                },
            )
            ll_token = short_token
            expires_in = 5184000  # 60 days
            if ll_resp.status_code == 200:
                ll_token = ll_resp.json().get("access_token", short_token)
                expires_in = ll_resp.json().get("expires_in", 5184000)

            # 3. Find connected Instagram Business / Creator Account
            accounts_resp = await client.get(
                f"https://graph.facebook.com/v19.0/me/accounts?fields=id,name,instagram_business_account&access_token={ll_token}"
            )
            ig_user_id = ""
            name = "Instagram Account"
            avatar = ""

            if accounts_resp.status_code == 200:
                pages = accounts_resp.json().get("data", [])
                for p in pages:
                    ig_acc = p.get("instagram_business_account")
                    if ig_acc and "id" in ig_acc:
                        ig_user_id = ig_acc["id"]
                        # Fetch Instagram Username
                        ig_info_resp = await client.get(
                            f"https://graph.facebook.com/v19.0/{ig_user_id}?fields=username,name,profile_picture_url&access_token={ll_token}"
                        )
                        if ig_info_resp.status_code == 200:
                            ig_info = ig_info_resp.json()
                            name = f"@{ig_info.get('username')}" if ig_info.get("username") else ig_info.get("name", name)
                            avatar = ig_info.get("profile_picture_url", "")
                        break

            account_data = {
                "connected": True,
                "platform": "instagram",
                "name": name,
                "ig_user_id": ig_user_id,
                "avatar_url": avatar,
                "access_token": ll_token,
                "expires_at": time.time() + int(expires_in),
                "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ"),
            }
            tokens_store["instagram"] = account_data
            _save_json(TOKENS_FILE, tokens_store)
            return account_data

        elif platform == "facebook":
            token_url = "https://graph.facebook.com/v19.0/oauth/access_token"
            params = {
                "client_id": client_id,
                "client_secret": client_secret,
                "redirect_uri": redirect_uri,
                "code": code,
            }
            resp = await client.get(token_url, params=params)
            resp.raise_for_status()
            access_token = resp.json().get("access_token")

            # Fetch User / Page Profile
            me_resp = await client.get(
                f"https://graph.facebook.com/v19.0/me?fields=id,name,picture&access_token={access_token}"
            )
            name = "Facebook Page"
            avatar = ""
            page_id = ""
            if me_resp.status_code == 200:
                me_data = me_resp.json()
                name = me_data.get("name", name)
                avatar = me_data.get("picture", {}).get("data", {}).get("url", "")
                page_id = me_data.get("id", "")

            account_data = {
                "connected": True,
                "platform": "facebook",
                "name": name,
                "account_id": page_id,
                "avatar_url": avatar,
                "access_token": access_token,
                "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ"),
            }
            tokens_store["facebook"] = account_data
            _save_json(TOKENS_FILE, tokens_store)
            return account_data

        elif platform == "x":
            token_url = "https://api.twitter.com/2/oauth2/token"
            code_verifier = get_pkce_verifier("x")
            auth_header = base64.b64encode(f"{client_id}:{client_secret}".encode()).decode() if client_secret else None
            headers = {"Content-Type": "application/x-www-form-urlencoded"}
            if auth_header:
                headers["Authorization"] = f"Basic {auth_header}"
            data = {
                "code": code,
                "grant_type": "authorization_code",
                "redirect_uri": redirect_uri,
                "client_id": client_id,
            }
            if code_verifier:
                data["code_verifier"] = code_verifier
            resp = await client.post(token_url, headers=headers, data=data)
            resp.raise_for_status()
            t_data = resp.json()
            access_token = t_data.get("access_token")
            refresh_token = t_data.get("refresh_token")
            expires_in = t_data.get("expires_in", 7200)

            # Fetch user info
            u_resp = await client.get(
                "https://api.twitter.com/2/users/me?user.fields=profile_image_url,username,name",
                headers={"Authorization": f"Bearer {access_token}"},
            )
            name = "X Profile"
            avatar = ""
            x_id = ""
            if u_resp.status_code == 200:
                u_data = u_resp.json().get("data", {})
                name = f"@{u_data.get('username')}" if u_data.get("username") else u_data.get("name", name)
                avatar = u_data.get("profile_image_url", "")
                x_id = u_data.get("id", "")

            account_data = {
                "connected": True,
                "platform": "x",
                "name": name,
                "account_id": x_id,
                "avatar_url": avatar,
                "access_token": access_token,
                "refresh_token": refresh_token,
                "expires_at": time.time() + int(expires_in),
                "updated_at": time.strftime("%Y-%m-%dT%H:%M:%SZ"),
            }
            tokens_store["x"] = account_data
            _save_json(TOKENS_FILE, tokens_store)
            return account_data

    raise ValueError(f"Platform tidak didukung: {platform}")


async def get_valid_token(platform: str, force_refresh: bool = False) -> Optional[str]:
    """Retrieve active access token, automatically refreshing if expired or near expiry."""
    tokens_store = _load_json(TOKENS_FILE)
    acc = tokens_store.get(platform)
    if not acc or not acc.get("connected"):
        return None

    # Check expiration (buffer 5 minutes)
    expires_at = acc.get("expires_at", 0)
    if not force_refresh and time.time() < (expires_at - 300):
        return acc.get("access_token")

    # Refresh token
    refresh_token = acc.get("refresh_token")
    if not refresh_token:
        return acc.get("access_token")

    creds = get_app_credentials(platform)
    client_id = creds.get("client_id")
    client_secret = creds.get("client_secret")

    async with httpx.AsyncClient(timeout=20.0) as client:
        try:
            if platform == "youtube":
                resp = await client.post(
                    "https://oauth2.googleapis.com/token",
                    data={
                        "client_id": client_id,
                        "client_secret": client_secret,
                        "refresh_token": refresh_token,
                        "grant_type": "refresh_token",
                    },
                )
                if resp.status_code == 200:
                    data = resp.json()
                    acc["access_token"] = data["access_token"]
                    acc["expires_at"] = time.time() + data.get("expires_in", 3600)
                    tokens_store[platform] = acc
                    _save_json(TOKENS_FILE, tokens_store)
                    return acc["access_token"]

            elif platform == "tiktok":
                resp = await client.post(
                    "https://open.tiktokapis.com/v2/oauth/token/",
                    headers={"Content-Type": "application/x-www-form-urlencoded"},
                    data={
                        "client_key": client_id,
                        "client_secret": client_secret,
                        "grant_type": "refresh_token",
                        "refresh_token": refresh_token,
                    },
                )
                if resp.status_code == 200:
                    payload = resp.json()
                    data = payload.get("data") or payload
                    acc["access_token"] = data.get("access_token", acc["access_token"])
                    acc["refresh_token"] = data.get("refresh_token", refresh_token)
                    acc["expires_at"] = time.time() + data.get("expires_in", 86400)
                    tokens_store[platform] = acc
                    _save_json(TOKENS_FILE, tokens_store)
                    return acc["access_token"]
        except Exception as err:
            print(f"Failed to refresh {platform} token: {err}")

    return acc.get("access_token")


async def sync_user_profile(platform: str) -> Optional[Dict[str, Any]]:
    """Fetch and update live profile info (avatar, username, name) for a connected account."""
    tokens_store = _load_json(TOKENS_FILE)
    acc = tokens_store.get(platform)
    if not acc or not acc.get("connected"):
        return None

    access_token = await get_valid_token(platform)
    if not access_token:
        return None

    async with httpx.AsyncClient(timeout=20.0) as client:
        try:
            if platform == "tiktok":
                fields = "open_id,union_id,avatar_url,avatar_url_100,avatar_large_url,display_name"
                u_resp = await client.get(
                    f"https://open.tiktokapis.com/v2/user/info/?fields={fields}",
                    headers={"Authorization": f"Bearer {access_token}"},
                )
                if u_resp.status_code == 200:
                    u_info = u_resp.json().get("data", {}).get("user", {})
                    display_name = u_info.get("display_name", "")
                    username = u_info.get("username") or display_name
                    avatar = u_info.get("avatar_large_url") or u_info.get("avatar_url_100") or u_info.get("avatar_url") or ""

                    if display_name:
                        acc["display_name"] = display_name
                        acc["name"] = display_name
                    if username:
                        acc["username"] = username
                    if avatar:
                        acc["avatar_url"] = avatar

                    # Try to fetch follower count & stats if authorized
                    try:
                        s_resp = await client.get(
                            "https://open.tiktokapis.com/v2/user/info/?fields=follower_count,video_count,likes_count",
                            headers={"Authorization": f"Bearer {access_token}"},
                        )
                        if s_resp.status_code == 200:
                            s_data = s_resp.json().get("data", {}).get("user", {})
                            if "follower_count" in s_data:
                                acc["followers_count"] = s_data["follower_count"]
                            if "video_count" in s_data:
                                acc["published_count"] = s_data["video_count"]
                    except Exception:
                        pass

                    tokens_store["tiktok"] = acc
                    _save_json(TOKENS_FILE, tokens_store)
                    return acc
        except Exception as e:
            print(f"Failed to sync profile for {platform}: {e}")
    return acc


def get_connected_accounts() -> List[Dict[str, Any]]:
    """Return public summary of all connected social accounts."""
    tokens_store = _load_json(TOKENS_FILE)
    accounts = []

    for plat in ["tiktok", "instagram", "youtube", "facebook", "x"]:
        acc = tokens_store.get(plat)
        if acc and acc.get("connected"):
            accounts.append({
                "platform": plat,
                "name": acc.get("name", plat.capitalize()),
                "username": acc.get("username") or acc.get("display_name") or "",
                "display_name": acc.get("display_name") or "",
                "avatar_url": acc.get("avatar_url", ""),
                "connected": True,
                "followers_count": acc.get("followers_count", 0),
                "published_count": acc.get("published_count", 0),
                "engagement_rate": acc.get("engagement_rate", 0.0),
                "updated_at": acc.get("updated_at", ""),
                "account_id": acc.get("channel_id") or acc.get("open_id") or acc.get("ig_user_id") or "",
            })
        else:
            accounts.append({
                "platform": plat,
                "name": f"{plat.capitalize()} (Not Connected)",
                "username": "",
                "display_name": "",
                "avatar_url": "",
                "connected": False,
                "followers_count": 0,
                "published_count": 0,
                "engagement_rate": 0.0,
                "updated_at": "",
                "account_id": "",
            })

    return accounts


def disconnect_account(platform: str) -> bool:
    """Disconnect and revoke token for the given platform."""
    tokens_store = _load_json(TOKENS_FILE)
    if platform in tokens_store:
        tokens_store[platform] = {"connected": False}
        _save_json(TOKENS_FILE, tokens_store)
        return True
    return False
