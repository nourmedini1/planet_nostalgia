import asyncio
import base64
import hashlib
import hmac
import re
import secrets
from datetime import UTC, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response
from pydantic import Field, HttpUrl, field_validator
from pymongo.errors import DuplicateKeyError

from .db import Store
from .models import StrictModel, new_id, now

SESSION_COOKIE = "pn_session"
SESSION_LIFETIME = timedelta(days=7)
_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_SCRYPT_N, _SCRYPT_R, _SCRYPT_P = 2**14, 8, 1


class RegisterInput(StrictModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=10, max_length=128)
    display_name: str = Field(min_length=2, max_length=40)
    role: Literal["fan", "artist"] = "fan"

    @field_validator("email")
    @classmethod
    def validate_email(cls, value: str) -> str:
        value = value.strip().casefold()
        if not _EMAIL.fullmatch(value):
            raise ValueError("Enter a valid email address.")
        return value

    @field_validator("display_name")
    @classmethod
    def validate_display_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Display name cannot be empty.")
        return value

    @field_validator("password")
    @classmethod
    def validate_password(cls, value: str) -> str:
        has_lower = any(c.islower() for c in value)
        has_upper = any(c.isupper() for c in value)
        has_digit = any(c.isdigit() for c in value)
        if not (has_lower and has_upper and has_digit):
            raise ValueError("Password must include an uppercase letter, a lowercase letter, and a number.")
        return value


class LoginInput(StrictModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        value = value.strip().casefold()
        if not _EMAIL.fullmatch(value):
            raise ValueError("Enter a valid email address.")
        return value


class ProfileInput(StrictModel):
    display_name: str | None = Field(None, min_length=2, max_length=40)
    avatar_url: HttpUrl | None = None
    bio: str | None = Field(None, max_length=500)


class PasswordInput(StrictModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=10, max_length=128)

    @field_validator("new_password")
    @classmethod
    def validate_password(cls, value: str) -> str:
        has_lower = any(c.islower() for c in value)
        has_upper = any(c.isupper() for c in value)
        has_digit = any(c.isdigit() for c in value)
        if not (has_lower and has_upper and has_digit):
            raise ValueError("Password must include an uppercase letter, a lowercase letter, and a number.")
        return value


def _public_user(user: dict) -> dict:
    public_fields = ("id", "email", "display_name", "role", "avatar_url", "bio", "created_at")
    return {key: user[key] for key in public_fields}


def _hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=_SCRYPT_N, r=_SCRYPT_R, p=_SCRYPT_P)
    return "$".join(
        (
            "scrypt",
            str(_SCRYPT_N),
            str(_SCRYPT_R),
            str(_SCRYPT_P),
            base64.urlsafe_b64encode(salt).decode(),
            base64.urlsafe_b64encode(digest).decode(),
        )
    )


def _verify_password(password: str, encoded: str) -> bool:
    try:
        scheme, n, r, p, salt, expected = encoded.split("$")
        if scheme != "scrypt":
            return False
        actual = hashlib.scrypt(
            password.encode(),
            salt=base64.urlsafe_b64decode(salt.encode()),
            n=int(n),
            r=int(r),
            p=int(p),
        )
        return hmac.compare_digest(actual, base64.urlsafe_b64decode(expected.encode()))
    except (ValueError, TypeError):
        return False


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class Accounts:
    def __init__(self, store: Store):
        self.store = store

    async def register(self, body: RegisterInput) -> tuple[dict, str]:
        password_hash = await asyncio.to_thread(_hash_password, body.password)
        user = {
            "id": new_id(),
            "email": body.email,
            "password_hash": password_hash,
            "display_name": body.display_name,
            "role": body.role,
            "avatar_url": None,
            "bio": "",
            "created_at": now(),
            "updated_at": now(),
        }
        try:
            await self.store.insert("users", user)
        except DuplicateKeyError as exc:
            raise HTTPException(409, "An account with this email already exists.") from exc
        token = await self.create_session(user["id"])
        return user, token

    async def authenticate(self, email: str, password: str) -> tuple[dict, str]:
        user = await self.store.get("users", {"email": email})
        if not user or not await asyncio.to_thread(_verify_password, password, user["password_hash"]):
            raise HTTPException(401, "Email or password is incorrect.")
        return user, await self.create_session(user["id"])

    async def create_session(self, user_id: str) -> str:
        token = secrets.token_urlsafe(32)
        await self.store.insert(
            "sessions",
            {
                "token_hash": token_hash(token),
                "user_id": user_id,
                "account_id": user_id,
                "expires_at": datetime.now(UTC) + SESSION_LIFETIME,
            },
        )
        return token


async def current_account(request: Request, pn_session: str | None = Cookie(None)) -> dict:
    if not pn_session:
        raise HTTPException(401, "Authentication is required.")
    store: Store = request.app.state.store
    session = await store.get(
        "sessions", {"token_hash": token_hash(pn_session), "account_id": {"$exists": True}}
    )
    if not session:
        raise HTTPException(401, "Authentication is required.")
    expires = session["expires_at"]
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=UTC)
    if expires < datetime.now(UTC):
        raise HTTPException(401, "Your session has expired. Please log in again.")
    user = await store.get("users", {"id": session["account_id"]})
    if not user:
        raise HTTPException(401, "Authentication is required.")
    return user


async def require_artist(user: dict = Depends(current_account)) -> dict:
    if user["role"] != "artist":
        raise HTTPException(403, "An artist account is required.")
    return user


def set_session_cookie(response: Response, token: str, request: Request) -> None:
    response.set_cookie(
        SESSION_COOKIE,
        token,
        httponly=True,
        secure=request.app.state.settings.public_origin.startswith("https://"),
        samesite="strict",
        max_age=int(SESSION_LIFETIME.total_seconds()),
        path="/",
    )


def create_auth_router() -> APIRouter:
    router = APIRouter()

    @router.post("/auth/register", status_code=201)
    async def register(body: RegisterInput, request: Request, response: Response):
        user, token = await request.app.state.accounts.register(body)
        set_session_cookie(response, token, request)
        return {"user": _public_user(user)}

    @router.post("/auth/login")
    async def login(body: LoginInput, request: Request, response: Response):
        user, token = await request.app.state.accounts.authenticate(body.email, body.password)
        set_session_cookie(response, token, request)
        return {"user": _public_user(user)}

    @router.post("/auth/logout")
    async def logout(request: Request, response: Response, pn_session: str | None = Cookie(None)):
        if pn_session:
            await request.app.state.store.db.sessions.delete_one({"token_hash": token_hash(pn_session)})
        response.delete_cookie(
            SESSION_COOKIE,
            path="/",
            httponly=True,
            secure=request.app.state.settings.public_origin.startswith("https://"),
            samesite="strict",
        )
        return {"logged_out": True}

    @router.get("/auth/me")
    async def me(user: dict = Depends(current_account)):
        return {"user": _public_user(user)}

    @router.patch("/auth/profile")
    async def update_profile(body: ProfileInput, request: Request, user: dict = Depends(current_account)):
        changes = body.model_dump(exclude_unset=True, mode="json")
        if not changes:
            raise HTTPException(422, "Provide at least one profile field to update.")
        for key, value in changes.items():
            if value is None:
                raise HTTPException(422, f"{key} cannot be null.")
            if key == "display_name":
                changes[key] = value.strip()
                if not changes[key]:
                    raise HTTPException(422, "Display name cannot be empty.")
            elif key == "avatar_url":
                if not value.startswith(("http://", "https://")):
                    raise HTTPException(422, "Avatar URL must use HTTP or HTTPS.")
            elif key == "bio":
                changes[key] = value.strip()
        changes["updated_at"] = now()
        await request.app.state.store.db.users.update_one({"id": user["id"]}, {"$set": changes})
        updated = await request.app.state.store.get("users", {"id": user["id"]})
        return {"user": _public_user(updated)}

    @router.put("/auth/password")
    async def change_password(
        body: PasswordInput,
        request: Request,
        pn_session: str | None = Cookie(None),
        user: dict = Depends(current_account),
    ):
        if not await asyncio.to_thread(_verify_password, body.current_password, user["password_hash"]):
            raise HTTPException(400, "Current password is incorrect.")
        if body.current_password == body.new_password:
            raise HTTPException(422, "New password must be different from the current password.")
        password_hash = await asyncio.to_thread(_hash_password, body.new_password)
        await request.app.state.store.db.users.update_one(
            {"id": user["id"]}, {"$set": {"password_hash": password_hash, "updated_at": now()}}
        )
        if pn_session:
            await request.app.state.store.db.sessions.delete_many(
                {"account_id": user["id"], "token_hash": {"$ne": token_hash(pn_session)}}
            )
        return {"password_changed": True}

    @router.post("/auth/artist/activate")
    async def activate_artist(request: Request, user: dict = Depends(current_account)):
        if user["role"] != "artist":
            await request.app.state.store.db.users.update_one(
                {"id": user["id"]}, {"$set": {"role": "artist", "updated_at": now()}}
            )
        updated = await request.app.state.store.get("users", {"id": user["id"]})
        return {"user": _public_user(updated)}

    return router
