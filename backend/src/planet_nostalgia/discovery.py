from datetime import UTC, datetime
import hashlib
import secrets

from fastapi import APIRouter, HTTPException, Request


def create_discovery_router() -> APIRouter:
    router = APIRouter()

    @router.get("/shows/random")
    async def random_show(request: Request):
        shows = await request.app.state.store.many("shows", limit=100000, sort=[("id", 1)])
        if not shows:
            raise HTTPException(404, "The catalog is empty.")
        index = int.from_bytes(secrets.token_bytes(8), "big") % len(shows)
        return {"show": shows[index], "reason": "random"}

    @router.get("/shows/of-the-day")
    async def show_of_the_day(request: Request):
        today = datetime.now(UTC).date()
        shows = await request.app.state.store.many("shows", limit=100000, sort=[("id", 1)])
        if not shows:
            raise HTTPException(404, "The catalog is empty.")
        anniversaries = [
            show
            for show in shows
            if (show.get("first_air_date") or "")[5:10] == today.strftime("%m-%d")
        ]
        editorial = [show for show in shows if show.get("daily_featured") is True]
        candidates = anniversaries or editorial or shows
        seed = int.from_bytes(hashlib.sha256(today.isoformat().encode()).digest()[:8], "big")
        selected = candidates[seed % len(candidates)]
        reason = (
            "anniversary"
            if anniversaries
            else "editorial_selection"
            if editorial
            else "daily_fallback"
        )
        return {
            "date": today.isoformat(),
            "reason": reason,
            "message": None
            if anniversaries or editorial
            else "No anniversary or editorial pick today; a catalog title was selected for the day.",
            "show": selected,
        }

    return router
