"""Email/password accounts using the existing User and revocable cookie sessions."""
import asyncio
import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import delete, func, select, text
from sqlalchemy.exc import IntegrityError

from . import database
from .config import settings
from .models import BrowserSession, PasswordAttempt, PasswordCredential, User

router = APIRouter()
COOKIE = "shortscraft_session"


def now():
    return datetime.now(timezone.utc)


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def password_hash(password, salt=None):
    salt = salt or secrets.token_hex(16)
    derived = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=32768, r=8, p=3, maxmem=67108864)
    return f"scrypt${salt}${derived.hex()}"


_DUMMY_HASH = password_hash(secrets.token_urlsafe(32))


def password_matches(password, encoded):
    try:
        algorithm, salt, _ = encoded.split("$")
        return algorithm == "scrypt" and hmac.compare_digest(password_hash(password, salt), encoded)
    except (ValueError, TypeError):
        return False


class SignIn(BaseModel):
    email: EmailStr = Field(max_length=254)
    password: str = Field(min_length=1, max_length=128)
    remember: bool = False


class SignUp(SignIn):
    name: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=10, max_length=128)
    terms_accepted: bool

    @field_validator("name")
    @classmethod
    def valid_name(cls, value):
        if not value.strip():
            raise ValueError("Enter your name")
        return value.strip()


def validate_origin(request):
    # Explicit origin validation also prevents login CSRF before a cookie exists.
    origin = request.headers.get("origin", "")
    if origin not in settings.allowed_origins:
        raise HTTPException(403, "Request origin is not allowed.")
    is_local = any(h in origin for h in ("localhost", "127.0.0.1"))
    if not is_local and request.headers.get("sec-fetch-site") == "cross-site":
        raise HTTPException(403, "Request origin is not allowed.")


async def rate_limit(email, request):
    ip = request.client.host if request.client else "unknown"
    email_key, ip_key = digest(email), digest(ip)
    async with database.session() as session:
        async with session.begin():
            # Transaction-scoped locks serialize counters across workers.
            for key in sorted([email_key, ip_key]):
                await session.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": int(key[:15], 16)})
            await session.execute(delete(PasswordAttempt).where(PasswordAttempt.created_at < now() - timedelta(hours=1)))
            counts = (await session.execute(select(
                func.count().filter(PasswordAttempt.email_hash == email_key),
                func.count().filter(PasswordAttempt.ip_hash == ip_key),
            ).where(PasswordAttempt.created_at >= now() - timedelta(minutes=15)))).one()
            if counts[0] >= 10 or counts[1] >= 40:
                raise HTTPException(429, "Too many attempts. Please try again in 15 minutes.", headers={"Retry-After": "900"})
            session.add(PasswordAttempt(email_hash=email_key, ip_hash=ip_key))


async def create_session(session, user_id, remember, request, response):
    previous = request.cookies.get(COOKIE)
    if previous:
        await session.execute(delete(BrowserSession).where(BrowserSession.token_hash == digest(previous)))
    await session.execute(delete(BrowserSession).where(BrowserSession.expires_at < now()))
    token = secrets.token_urlsafe(32)
    ttl = (30 * 24 if remember else 12) * 3600
    session.add(BrowserSession(token_hash=digest(token), user_id=user_id, expires_at=now() + timedelta(seconds=ttl)))
    response.set_cookie(COOKIE, token, httponly=True, secure=settings.frontend_url.startswith("https://"),
                        samesite="strict", path="/", max_age=ttl if remember else None)
    response.headers["Cache-Control"] = "no-store"


async def session_user_id(request):
    token = request.cookies.get(COOKIE)
    if not token or len(token) > 128:
        return None
    async with database.session() as session:
        return (await session.execute(select(BrowserSession.user_id).where(
            BrowserSession.token_hash == digest(token), BrowserSession.expires_at > now(),
        ))).scalar_one_or_none()


@router.post("/api/auth/sign-up", status_code=201)
async def sign_up(payload: SignUp, request: Request, response: Response):
    validate_origin(request)
    if not payload.terms_accepted:
        raise HTTPException(400, "Please accept the Terms and Privacy Policy.")
    email = str(payload.email).strip().lower()
    await rate_limit(email, request)
    encoded = await asyncio.to_thread(password_hash, payload.password)
    try:
        async with database.session() as session:
            async with session.begin():
                # Never attach a password to an existing Google/magic-link user
                # without proving ownership of that account.
                if (await session.execute(select(User.id).where(User.email == email))).scalar_one_or_none():
                    raise HTTPException(409, "An account with this email already exists. Please sign in.")
                user = User(email=email, last_login_at=now())
                session.add(user)
                await session.flush()
                session.add(PasswordCredential(user_id=user.id, name=payload.name, password_hash=encoded))
                await create_session(session, user.id, payload.remember, request, response)
    except IntegrityError:
        raise HTTPException(409, "An account with this email already exists. Please sign in.") from None
    return {"ok": True}


@router.post("/api/auth/sign-in")
async def sign_in(payload: SignIn, request: Request, response: Response):
    validate_origin(request)
    email = str(payload.email).strip().lower()
    await rate_limit(email, request)
    async with database.session() as session:
        async with session.begin():
            row = (await session.execute(select(User, PasswordCredential).join(
                PasswordCredential, PasswordCredential.user_id == User.id,
            ).where(User.email == email))).first()
            valid = await asyncio.to_thread(password_matches, payload.password, row[1].password_hash if row else _DUMMY_HASH)
            if not row or not valid:
                raise HTTPException(401, "Email or password is incorrect. Please try again.")
            row[0].last_login_at = now()
            await create_session(session, row[0].id, payload.remember, request, response)
    return {"ok": True}


@router.post("/api/auth/logout")
async def logout(request: Request, response: Response):
    validate_origin(request)
    token = request.cookies.get(COOKIE)
    if token:
        async with database.session() as session:
            async with session.begin():
                await session.execute(delete(BrowserSession).where(BrowserSession.token_hash == digest(token)))
    response.delete_cookie(COOKIE, path="/", httponly=True, samesite="strict", secure=settings.frontend_url.startswith("https://"))
    response.headers["Cache-Control"] = "no-store"
    return {"ok": True}
