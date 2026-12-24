from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Cookie, Depends, HTTPException, Query, Request, Response
from pydantic import Field, HttpUrl, field_validator
from pymongo.errors import DuplicateKeyError

from .auth import current_account, require_artist, token_hash
from .models import StrictModel, new_id, now


class ArtworkCreate(StrictModel):
    title: str = Field(min_length=1, max_length=150)
    description: str = Field("", max_length=2000)
    image_url: HttpUrl
    show_ids: list[str] = Field(default_factory=list, max_length=10)
    status: Literal["draft", "published"] = "draft"

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Artwork title cannot be empty.")
        return value


class ArtworkUpdate(StrictModel):
    title: str | None = Field(None, min_length=1, max_length=150)
    description: str | None = Field(None, max_length=2000)
    image_url: HttpUrl | None = None
    show_ids: list[str] | None = Field(None, max_length=10)
    status: Literal["draft", "published"] | None = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str | None) -> str | None:
        if value is not None and not value.strip():
            raise ValueError("Artwork title cannot be empty.")
        return value.strip() if value is not None else value


def _public_artwork(item: dict) -> dict:
    return {key: value for key, value in item.items() if key not in {"_id"}}


def create_products_router() -> APIRouter:
    router = APIRouter()

    @router.get("/artists")
    async def list_artists(
        request: Request,
        limit: int = Query(20, ge=1, le=50),
        offset: int = Query(0, ge=0),
    ):
        users = await request.app.state.store.many(
            "users", {"role": "artist"}, limit=limit + offset, sort=[("created_at", -1)]
        )
        return {
            "items": [
                {k: user[k] for k in ("id", "display_name", "avatar_url", "bio", "created_at")}
                for user in users[offset:]
            ],
            "limit": limit,
            "offset": offset,
        }

    @router.get("/artists/{artist_id}")
    async def artist_profile(
        artist_id: str,
        request: Request,
        viewer: dict | None = Depends(_optional_account),
    ):
        artist = await request.app.state.store.get("users", {"id": artist_id, "role": "artist"})
        if not artist:
            raise HTTPException(404, "Artist not found.")
        if not viewer or viewer["id"] != artist_id:
            await request.app.state.store.insert(
                "profile_views", {"artist_id": artist_id, "created_at": now()}
            )
        works = await request.app.state.store.many(
            "artworks", {"artist_id": artist_id, "status": "published"}, sort=[("created_at", -1)]
        )
        return {
            "artist": {k: artist[k] for k in ("id", "display_name", "avatar_url", "bio", "created_at")},
            "artworks": [_public_artwork(item) for item in works],
        }

    @router.get("/me/watchlist")
    async def watchlist(
        request: Request,
        user: dict = Depends(current_account),
        limit: int = Query(100, ge=1, le=200),
        offset: int = Query(0, ge=0),
    ):
        entries = await request.app.state.store.many(
            "watchlist", {"user_id": user["id"]}, limit=limit + offset, sort=[("created_at", -1)]
        )
        items = []
        for entry in entries[offset:]:
            show = await request.app.state.store.get("shows", {"id": entry["show_id"]})
            if show:
                items.append({"added_at": entry["created_at"], "show": show})
        return {"items": items, "limit": limit, "offset": offset}

    @router.post("/me/watchlist/{show_id}", status_code=201)
    async def add_watchlist(show_id: str, request: Request, user: dict = Depends(current_account)):
        show = await request.app.state.store.get("shows", {"id": show_id})
        if not show:
            raise HTTPException(404, "This show is not in the local catalog.")
        record = {
            "id": new_id(),
            "user_id": user["id"],
            "show_id": show_id,
            "created_at": now(),
        }
        try:
            await request.app.state.store.insert("watchlist", record)
        except DuplicateKeyError:
            record = await request.app.state.store.get(
                "watchlist", {"user_id": user["id"], "show_id": show_id}
            )
        return {"show_id": show_id, "saved": True, "added_at": record["created_at"]}

    @router.delete("/me/watchlist/{show_id}", status_code=204)
    async def remove_watchlist(show_id: str, request: Request, user: dict = Depends(current_account)):
        await request.app.state.store.db.watchlist.delete_one({"user_id": user["id"], "show_id": show_id})
        return Response(status_code=204)

    @router.get("/artworks")
    async def published_artworks(
        request: Request,
        show_id: str | None = None,
        limit: int = Query(20, ge=1, le=50),
        offset: int = Query(0, ge=0),
    ):
        query = {"status": "published"}
        if show_id:
            query["show_ids"] = show_id
        items = await request.app.state.store.many(
            "artworks", query, limit=limit + offset, sort=[("created_at", -1)]
        )
        return {
            "items": [_public_artwork(item) for item in items[offset:]],
            "limit": limit,
            "offset": offset,
        }

    @router.get("/artworks/{artwork_id}")
    async def artwork(artwork_id: str, request: Request, user: dict | None = Depends(_optional_account)):
        item = await request.app.state.store.get("artworks", {"id": artwork_id})
        if not item or (item["status"] != "published" and (not user or item["artist_id"] != user["id"])):
            raise HTTPException(404, "Artwork not found.")
        return _public_artwork(item)

    @router.get("/me/artworks")
    async def my_artworks(
        request: Request,
        user: dict = Depends(require_artist),
        status: Literal["draft", "published"] | None = None,
    ):
        query = {"artist_id": user["id"]}
        if status:
            query["status"] = status
        items = await request.app.state.store.many("artworks", query, sort=[("updated_at", -1)])
        return {"items": [_public_artwork(item) for item in items]}

    @router.post("/me/artworks", status_code=201)
    async def create_artwork(body: ArtworkCreate, request: Request, user: dict = Depends(require_artist)):
        await _validate_shows(request, body.show_ids)
        timestamp = now()
        item = {
            "id": new_id(),
            "artist_id": user["id"],
            **body.model_dump(mode="json"),
            "created_at": timestamp,
            "updated_at": timestamp,
        }
        await request.app.state.store.insert("artworks", item)
        return _public_artwork(item)

    @router.patch("/me/artworks/{artwork_id}")
    async def update_artwork(
        artwork_id: str, body: ArtworkUpdate, request: Request, user: dict = Depends(require_artist)
    ):
        item = await request.app.state.store.get("artworks", {"id": artwork_id})
        if not item:
            raise HTTPException(404, "Artwork not found.")
        if item["artist_id"] != user["id"]:
            raise HTTPException(403, "You can only modify your own artworks.")
        changes = body.model_dump(exclude_unset=True, mode="json")
        if not changes:
            raise HTTPException(422, "Provide at least one artwork field to update.")
        if any(value is None for value in changes.values()):
            raise HTTPException(422, "Artwork fields cannot be null.")
        if "show_ids" in changes:
            await _validate_shows(request, changes["show_ids"])
        changes["updated_at"] = now()
        await request.app.state.store.db.artworks.update_one({"id": artwork_id}, {"$set": changes})
        return _public_artwork(await request.app.state.store.get("artworks", {"id": artwork_id}))

    @router.delete("/me/artworks/{artwork_id}", status_code=204)
    async def delete_artwork(artwork_id: str, request: Request, user: dict = Depends(require_artist)):
        item = await request.app.state.store.get("artworks", {"id": artwork_id})
        if not item:
            raise HTTPException(404, "Artwork not found.")
        if item["artist_id"] != user["id"]:
            raise HTTPException(403, "You can only delete your own artworks.")
        comments = await request.app.state.store.many(
            "comments", {"target_type": "artwork", "target_id": artwork_id}, limit=100000
        )
        comment_ids = [comment["id"] for comment in comments]
        if comment_ids:
            await request.app.state.store.db.likes.delete_many(
                {"target_type": "comment", "target_id": {"$in": comment_ids}}
            )
            await request.app.state.store.db.comments.delete_many({"id": {"$in": comment_ids}})
        await request.app.state.store.db.likes.delete_many(
            {"target_type": "artwork", "target_id": artwork_id}
        )
        await request.app.state.store.db.reposts.delete_many(
            {"target_type": "artwork", "target_id": artwork_id}
        )
        await request.app.state.store.db.artworks.delete_one({"id": artwork_id, "artist_id": user["id"]})
        return Response(status_code=204)

    return router


async def _optional_account(request: Request, pn_session: str | None = Cookie(None)) -> dict | None:
    if not pn_session:
        return None
    session = await request.app.state.store.get(
        "sessions", {"token_hash": token_hash(pn_session), "account_id": {"$exists": True}}
    )
    if not session:
        return None
    expires = session["expires_at"]
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=UTC)
    if expires < datetime.now(UTC):
        return None
    return await request.app.state.store.get("users", {"id": session["account_id"]})


async def _validate_shows(request: Request, show_ids: list[str]) -> None:
    if len(set(show_ids)) != len(show_ids):
        raise HTTPException(422, "A show can only be linked once.")
    for show_id in show_ids:
        if not await request.app.state.store.get("shows", {"id": show_id}):
            raise HTTPException(404, f"Show '{show_id}' is not in the local catalog.")
