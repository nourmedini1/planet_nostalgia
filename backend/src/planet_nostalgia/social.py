from datetime import UTC, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import Field, field_validator
from pymongo.errors import DuplicateKeyError

from .auth import current_account, require_artist
from .models import StrictModel, new_id, now

ContentType = Literal["review", "artwork", "comment"]


class CommentInput(StrictModel):
    text: str = Field(min_length=1, max_length=2000)

    @field_validator("text")
    @classmethod
    def validate_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Comment cannot be empty.")
        return value


def _public_user(user: dict | None, fallback_id: str) -> dict:
    return {
        "id": fallback_id,
        "display_name": user.get("display_name", "Community member") if user else "Community member",
        "avatar_url": user.get("avatar_url") if user else None,
    }


def create_social_router() -> APIRouter:
    router = APIRouter()

    @router.get("/content/{target_type}/{target_id}/likes")
    async def likes(target_type: ContentType, target_id: str, request: Request):
        await _resolve_target(request, target_type, target_id)
        count = await request.app.state.store.db.likes.count_documents(
            {"target_type": target_type, "target_id": target_id}
        )
        return {"target_type": target_type, "target_id": target_id, "like_count": count}

    @router.post("/content/{target_type}/{target_id}/likes", status_code=201)
    async def like(
        target_type: ContentType,
        target_id: str,
        request: Request,
        user: dict = Depends(current_account),
    ):
        await _resolve_target(request, target_type, target_id)
        record = {
            "id": new_id(),
            "user_id": user["id"],
            "target_type": target_type,
            "target_id": target_id,
            "created_at": now(),
        }
        try:
            await request.app.state.store.insert("likes", record)
        except DuplicateKeyError:
            pass
        count = await request.app.state.store.db.likes.count_documents(
            {"target_type": target_type, "target_id": target_id}
        )
        return {"target_type": target_type, "target_id": target_id, "liked": True, "like_count": count}

    @router.delete("/content/{target_type}/{target_id}/likes", status_code=200)
    async def unlike(
        target_type: ContentType,
        target_id: str,
        request: Request,
        user: dict = Depends(current_account),
    ):
        await _resolve_target(request, target_type, target_id)
        await request.app.state.store.db.likes.delete_one(
            {
                "user_id": user["id"],
                "target_type": target_type,
                "target_id": target_id,
            }
        )
        count = await request.app.state.store.db.likes.count_documents(
            {"target_type": target_type, "target_id": target_id}
        )
        return {"target_type": target_type, "target_id": target_id, "liked": False, "like_count": count}

    @router.get("/content/{target_type}/{target_id}/comments")
    async def comments(
        target_type: Literal["review", "artwork"],
        target_id: str,
        request: Request,
        limit: int = Query(50, ge=1, le=100),
        offset: int = Query(0, ge=0),
    ):
        await _resolve_target(request, target_type, target_id)
        roots = await request.app.state.store.many(
            "comments",
            {"target_type": target_type, "target_id": target_id, "parent_comment_id": None},
            limit=limit + offset,
            sort=[("created_at", 1)],
        )
        roots = roots[offset:]
        rows = []
        for root in roots:
            root["replies"] = await request.app.state.store.many(
                "comments",
                {"target_type": target_type, "target_id": target_id, "parent_comment_id": root["id"]},
                sort=[("created_at", 1)],
            )
            rows.append(await _enrich_comment(request, root))
        return {"items": rows, "limit": limit, "offset": offset}

    @router.post("/content/{target_type}/{target_id}/comments", status_code=201)
    async def create_comment(
        target_type: Literal["review", "artwork"],
        target_id: str,
        body: CommentInput,
        request: Request,
        user: dict = Depends(current_account),
    ):
        await _resolve_target(request, target_type, target_id)
        return await _insert_comment(request, body.text, user, target_type, target_id, None)

    @router.get("/comments/{comment_id}/replies")
    async def replies(comment_id: str, request: Request):
        parent = await request.app.state.store.get("comments", {"id": comment_id})
        if not parent:
            raise HTTPException(404, "Comment not found.")
        await _resolve_target(request, parent["target_type"], parent["target_id"])
        rows = await request.app.state.store.many(
            "comments",
            {
                "target_type": parent["target_type"],
                "target_id": parent["target_id"],
                "parent_comment_id": comment_id,
            },
            sort=[("created_at", 1)],
        )
        return {"items": [await _enrich_comment(request, row) for row in rows]}

    @router.post("/comments/{comment_id}/replies", status_code=201)
    async def create_reply(
        comment_id: str,
        body: CommentInput,
        request: Request,
        user: dict = Depends(current_account),
    ):
        parent = await request.app.state.store.get("comments", {"id": comment_id})
        if not parent:
            raise HTTPException(404, "Comment not found.")
        if parent["parent_comment_id"] is not None:
            raise HTTPException(422, "Replies can only be added to a top-level comment.")
        await _resolve_target(request, parent["target_type"], parent["target_id"])
        return await _insert_comment(
            request, body.text, user, parent["target_type"], parent["target_id"], comment_id
        )

    @router.post("/content/{target_type}/{target_id}/reposts", status_code=201)
    async def repost(
        target_type: Literal["review", "artwork"],
        target_id: str,
        request: Request,
        user: dict = Depends(current_account),
    ):
        await _resolve_target(request, target_type, target_id)
        item = {
            "id": new_id(),
            "user_id": user["id"],
            "target_type": target_type,
            "target_id": target_id,
            "created_at": now(),
        }
        try:
            await request.app.state.store.insert("reposts", item)
        except DuplicateKeyError:
            item = await request.app.state.store.get(
                "reposts",
                {"user_id": user["id"], "target_type": target_type, "target_id": target_id},
            )
        return {"id": item["id"], "reposted": True, "created_at": item["created_at"]}

    @router.delete("/content/{target_type}/{target_id}/reposts", status_code=200)
    async def undo_repost(
        target_type: Literal["review", "artwork"],
        target_id: str,
        request: Request,
        user: dict = Depends(current_account),
    ):
        await request.app.state.store.db.reposts.delete_one(
            {"user_id": user["id"], "target_type": target_type, "target_id": target_id}
        )
        return {"reposted": False}

    @router.get("/me/feed")
    async def activity_feed(
        request: Request,
        user: dict = Depends(current_account),
        limit: int = Query(30, ge=1, le=100),
        offset: int = Query(0, ge=0),
    ):
        records = await request.app.state.store.many(
            "reposts", {"user_id": user["id"]}, limit=limit + offset, sort=[("created_at", -1)]
        )
        items = []
        for record in records[offset:]:
            try:
                original = await _resolve_target(request, record["target_type"], record["target_id"])
            except HTTPException as exc:
                if exc.status_code == 404:
                    continue
                raise
            items.append(
                {
                    "id": record["id"],
                    "created_at": record["created_at"],
                    "reposted_by": _public_user(user, user["id"]),
                    "original": original,
                }
            )
        return {"items": items, "limit": limit, "offset": offset}

    @router.get("/me/artist/dashboard")
    async def artist_dashboard(request: Request, user: dict = Depends(require_artist)):
        artworks = await request.app.state.store.many(
            "artworks",
            {"artist_id": user["id"], "status": "published"},
            sort=[("created_at", -1)],
        )
        cutoff = (datetime.now(UTC) - timedelta(days=30)).isoformat()
        show_ids = list({sid for artwork in artworks for sid in artwork.get("show_ids", [])})
        search_counts: dict[str, int] = {}
        if show_ids:
            cursor = await request.app.state.store.db.search_events.aggregate(
                [
                    {"$match": {"created_at": {"$gte": cutoff}, "show_ids": {"$in": show_ids}}},
                    {"$unwind": "$show_ids"},
                    {"$match": {"show_ids": {"$in": show_ids}}},
                    {"$group": {"_id": "$show_ids", "count": {"$sum": 1}}},
                ]
            )
            search_counts = {row["_id"]: row["count"] async for row in cursor}

        results = []
        for artwork in artworks:
            aid = artwork["id"]
            filter_target = {"target_type": "artwork", "target_id": aid}
            like_count = await request.app.state.store.db.likes.count_documents(filter_target)
            comment_count = await request.app.state.store.db.comments.count_documents(filter_target)
            recent = await request.app.state.store.many(
                "comments", filter_target, limit=5, sort=[("created_at", -1)]
            )
            results.append(
                {
                    "artwork": artwork,
                    "like_count": like_count,
                    "comment_count": comment_count,
                    "search_count_30d": sum(search_counts.get(sid, 0) for sid in artwork.get("show_ids", [])),
                    "recent_comments": [
                        await _enrich_comment(request, comment) for comment in recent
                    ],
                }
            )
        profile_views = await request.app.state.store.db.profile_views.count_documents(
            {"artist_id": user["id"], "created_at": {"$gte": cutoff}}
        )
        return {
            "artist_id": user["id"],
            "period_days": 30,
            "profile_views": profile_views,
            "published_artwork_count": len(artworks),
            "artworks": results,
        }

    return router


async def _resolve_target(request: Request, target_type: str, target_id: str) -> dict:
    store = request.app.state.store
    if target_type == "review":
        item = await store.get("reviews", {"id": target_id, "is_test": False})
        if item:
            author = await store.get("users", {"id": item["user_id"]})
            return {
                "type": "review",
                "id": item["id"],
                "show_id": item["show_id"],
                "rating": item["rating"],
                "comment": item["comment"],
                "created_at": item["updated_at"],
                "author": _public_user(author, item["user_id"]),
            }
    elif target_type == "artwork":
        item = await store.get("artworks", {"id": target_id, "status": "published"})
        if item:
            author = await store.get("users", {"id": item["artist_id"]})
            return {
                "type": "artwork",
                **item,
                "author": _public_user(author, item["artist_id"]),
            }
    elif target_type == "comment":
        item = await store.get("comments", {"id": target_id})
        if item:
            return await _resolve_target(request, item["target_type"], item["target_id"])
    else:
        raise HTTPException(422, "Unsupported content type.")
    raise HTTPException(404, "Content not found or not publicly available.")


async def _insert_comment(
    request: Request,
    text: str,
    user: dict,
    target_type: str,
    target_id: str,
    parent_comment_id: str | None,
) -> dict:
    item = {
        "id": new_id(),
        "user_id": user["id"],
        "target_type": target_type,
        "target_id": target_id,
        "parent_comment_id": parent_comment_id,
        "text": text,
        "created_at": now(),
    }
    await request.app.state.store.insert("comments", item)
    item["author"] = _public_user(user, user["id"])
    item["like_count"] = 0
    item["replies"] = []
    return item


async def _enrich_comment(request: Request, item: dict) -> dict:
    user = await request.app.state.store.get("users", {"id": item["user_id"]})
    replies = item.pop("replies", [])
    return {
        **item,
        "author": _public_user(user, item["user_id"]),
        "like_count": await request.app.state.store.db.likes.count_documents(
            {"target_type": "comment", "target_id": item["id"]}
        ),
        "replies": [await _enrich_comment(request, reply) for reply in replies],
    }

