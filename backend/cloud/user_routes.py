"""FastAPI routes for User Preferences, BYOK Keys, and Job Library.

Provides cloud-persisted state to replace browser localStorage:
- GET/PUT  /api/user/preferences
- GET/POST /api/user/keys
- DELETE   /api/user/keys/{provider}
- GET      /api/user/jobs
"""
from typing import Optional, Dict, Any
from fastapi import APIRouter, Request, HTTPException, Depends
from pydantic import BaseModel

from .auth import get_current_user_optional, CurrentUser
from .persistence import (
    get_user_preferences,
    upsert_user_preferences,
    get_user_byok_keys,
    save_user_byok_key,
    delete_user_byok_key,
    list_user_jobs,
)
from .models import User
from .database import session as db_session
from sqlalchemy import select

router = APIRouter(prefix="/api/user", tags=["User State & BYOK"])

DEFAULT_USER_EMAIL = "creator@shortscraft.local"


async def get_or_create_default_user() -> CurrentUser:
    """Ensure a persistent default user exists in Neon DB for unauthenticated / guest usage."""
    async with db_session() as session:
        # Check if default user exists
        stmt = select(User).where(User.email == DEFAULT_USER_EMAIL)
        res = await session.execute(stmt)
        user = res.scalar_one_or_none()
        if user is None:
            # Check if any user exists in the DB
            res_any = await session.execute(select(User).limit(1))
            user = res_any.scalar_one_or_none()
            if user is None:
                user = User(email=DEFAULT_USER_EMAIL)
                session.add(user)
                await session.commit()
                await session.refresh(user)
        return CurrentUser(id=user.id, email=user.email, entitled=True)


async def require_auth(request: Request) -> CurrentUser:
    """Return the authenticated user or fall back to the default persistent user."""
    user = await get_current_user_optional(request)
    if user is None:
        user = await get_or_create_default_user()
    return user


# ------------------------------------------------------------------------------
# User Preferences Models & Routes
# ------------------------------------------------------------------------------

class PreferencesPayload(BaseModel):
    sidebar_collapsed: Optional[bool] = None
    theme: Optional[str] = None
    hook_prefs: Optional[Dict[str, Any]] = None
    watermark_settings: Optional[Dict[str, Any]] = None
    editor_settings: Optional[Dict[str, Any]] = None
    onboarding_completed: Optional[bool] = None


@router.get("/preferences")
async def get_preferences(user: CurrentUser = Depends(require_auth)):
    return await get_user_preferences(user.id)


@router.put("/preferences")
async def update_preferences(
    payload: PreferencesPayload,
    user: CurrentUser = Depends(require_auth)
):
    updates = payload.dict(exclude_unset=True)
    return await upsert_user_preferences(user.id, updates)


# ------------------------------------------------------------------------------
# BYOK API Keys Models & Routes
# ------------------------------------------------------------------------------

class SaveKeyPayload(BaseModel):
    provider: str
    api_key: str
    base_url: Optional[str] = None
    model_name: Optional[str] = None
    extra_config: Optional[Dict[str, Any]] = None


@router.get("/keys")
async def list_keys(user: CurrentUser = Depends(require_auth)):
    keys = await get_user_byok_keys(user.id)
    return {"keys": keys}


@router.post("/keys")
async def save_key(
    payload: SaveKeyPayload,
    user: CurrentUser = Depends(require_auth)
):
    if not payload.provider or not payload.api_key:
        raise HTTPException(status_code=400, detail="provider and api_key are required")
    
    await save_user_byok_key(
        user_id=user.id,
        provider=payload.provider,
        api_key=payload.api_key,
        base_url=payload.base_url,
        model_name=payload.model_name,
        extra_config=payload.extra_config
    )
    return {"status": "ok", "provider": payload.provider.lower()}


@router.delete("/keys/{provider}")
async def delete_key(
    provider: str,
    user: CurrentUser = Depends(require_auth)
):
    deleted = await delete_user_byok_key(user.id, provider)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"No key found for provider {provider}")
    return {"status": "deleted", "provider": provider.lower()}


# ------------------------------------------------------------------------------
# User Jobs History
# ------------------------------------------------------------------------------

@router.get("/jobs")
async def list_jobs(
    limit: int = 30,
    user: CurrentUser = Depends(require_auth)
):
    jobs = await list_user_jobs(user.id, limit=limit)
    return {"jobs": jobs}
