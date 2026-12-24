from typing import Any

from pymongo import AsyncMongoClient
from pymongo.errors import DuplicateKeyError

from .config import Settings
from .models import now


class Store:
    def __init__(self, settings: Settings):
        self.client = AsyncMongoClient(settings.mongo_uri.get_secret_value(), serverSelectionTimeoutMS=4000)
        self.db = self.client[settings.mongo_db]

    async def initialize(self):
        await self.client.admin.command("ping")
        indexes = {
            "shows": [("id", True)],
            "characters": [("id", True), ("show_id", False)],
            "episodes": [("id", True), ("show_id", False)],
            "source_links": [("key", True)],
            "conversations": [("id", True), ("user_id", False)],
            "runs": [("id", True), ("conversation_id", False)],
            "quiz_sessions": [("id", True), ("conversation_id", False)],
            "activities": [("id", True), ("conversation_id", False)],
            "working_memory": [("conversation_id", True)],
            "episodic_memory": [("id", True)],
            "flow_memory": [("id", True)],
            "sessions": [("token_hash", True)],
            "users": [("id", True), ("email", True)],
            "watchlist": [("id", True)],
            "artworks": [("id", True)],
            "likes": [("id", True)],
            "comments": [("id", True)],
            "reposts": [("id", True)],
            "personas": [("user_id", True)],
            "cache": [("key", True)],
            "checkpoints": [("key", True)],
        }
        for name, specs in indexes.items():
            for field, unique in specs:
                await self.db[name].create_index(field, unique=unique)
        await self.db.reviews.create_index([("show_id", 1), ("user_id", 1)], unique=True)
        await self.db.watchlist.create_index([("user_id", 1), ("show_id", 1)], unique=True)
        await self.db.artworks.create_index([("artist_id", 1), ("status", 1), ("created_at", -1)])
        await self.db.likes.create_index(
            [("user_id", 1), ("target_type", 1), ("target_id", 1)], unique=True
        )
        await self.db.likes.create_index([("target_type", 1), ("target_id", 1)])
        await self.db.comments.create_index(
            [("target_type", 1), ("target_id", 1), ("parent_comment_id", 1), ("created_at", 1)]
        )
        await self.db.reposts.create_index(
            [("user_id", 1), ("target_type", 1), ("target_id", 1)], unique=True
        )
        await self.db.reposts.create_index([("user_id", 1), ("created_at", -1)])
        await self.db.search_events.create_index([("created_at", 1), ("show_ids", 1)])
        await self.db.profile_views.create_index([("artist_id", 1), ("created_at", 1)])
        await self.db.run_events.create_index([("run_id", 1), ("seq", 1)], unique=True)
        await self.db.messages.create_index([("conversation_id", 1), ("created_at", 1)])
        await self.db.sessions.create_index("expires_at", expireAfterSeconds=0)

    async def close(self):
        await self.client.close()

    async def get(self, name: str, query: dict) -> dict | None:
        return await self.db[name].find_one(query, {"_id": 0})

    async def many(
        self,
        name: str,
        query: dict | None = None,
        *,
        limit: int = 1000,
        sort: list[tuple[str, int]] | None = None,
    ) -> list[dict]:
        cursor = self.db[name].find(query or {}, {"_id": 0})
        if sort:
            cursor = cursor.sort(sort)
        return await cursor.limit(limit).to_list()

    async def put(self, name: str, query: dict, value: dict):
        await self.db[name].replace_one(query, value, upsert=True)

    async def insert(self, name: str, value: dict):
        await self.db[name].insert_one(dict(value))

    async def cache_get(self, key: str, max_age: float) -> Any | None:
        import time

        record = await self.get("cache", {"key": key})
        return record["value"] if record and time.time() - record["ts"] < max_age else None

    async def cache_put(self, key: str, value: Any):
        import time
        from .context import current_run, mutation_guard

        async with mutation_guard(current_run.get()):
            await self.put("cache", {"key": key}, {"key": key, "ts": time.time(), "value": value})

    async def recover(self):
        await self.db.runs.update_many(
            {"status": {"$in": ["running", "queued"]}}, {"$set": {"status": "interrupted", "ended_at": now()}}
        )
        for collection in ("activities", "quiz_sessions"):
            await self.db[collection].update_many({"status": "active"}, {"$set": {"status": "paused"}})


__all__ = ["Store", "DuplicateKeyError"]
