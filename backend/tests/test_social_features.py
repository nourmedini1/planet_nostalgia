from datetime import UTC, datetime, timedelta

import httpx

from planet_nostalgia.api import create_app
from planet_nostalgia.models import Show


async def _register(client, email, role="fan"):
    return await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "password": "NostalgiaPassword123",
            "display_name": email.split("@")[0],
            "role": role,
        },
    )


async def test_social_likes_nested_comments_reposts_and_discovery(settings, store, show):
    yesterday = datetime.now(UTC).date() - timedelta(days=1)
    show["first_air_date"] = yesterday.isoformat()
    show["daily_featured"] = True
    await store.put("shows", {"id": show["id"]}, show)
    app = create_app(settings, engine_override=object())
    async with app.router.lifespan_context(app):
        async with (
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as alice,
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as bob,
        ):
            assert (await _register(alice, "alice@example.test")).status_code == 201
            assert (await _register(bob, "bob@example.test")).status_code == 201
            review = await alice.put(
                f"/api/v1/shows/{show['id']}/review",
                json={"rating": 9, "comment": "A treasured childhood favorite."},
            )
            review_id = review.json()["id"]
            like = await bob.post(f"/api/v1/content/review/{review_id}/likes")
            assert like.status_code == 201 and like.json()["like_count"] == 1
            assert (await bob.post(f"/api/v1/content/review/{review_id}/likes")).json()["like_count"] == 1

            root = await bob.post(
                f"/api/v1/content/review/{review_id}/comments", json={"text": "I remember this!"}
            )
            root_id = root.json()["id"]
            reply = await alice.post(
                f"/api/v1/comments/{root_id}/replies", json={"text": "Me too."}
            )
            assert reply.status_code == 201
            thread = await bob.get(f"/api/v1/content/review/{review_id}/comments")
            assert thread.json()["items"][0]["replies"][0]["text"] == "Me too."
            comment_like = await alice.post(f"/api/v1/content/comment/{root_id}/likes")
            assert comment_like.json()["like_count"] == 1
            unliked = await alice.delete(f"/api/v1/content/comment/{root_id}/likes")
            assert unliked.json()["like_count"] == 0

            repost = await bob.post(f"/api/v1/content/review/{review_id}/reposts")
            assert repost.status_code == 201
            feed = await bob.get("/api/v1/me/feed")
            assert feed.json()["items"][0]["original"]["id"] == review_id
            assert feed.json()["items"][0]["original"]["author"]["display_name"] == "alice"
            assert (await bob.delete(f"/api/v1/content/review/{review_id}/reposts")).json() == {
                "reposted": False
            }
            assert (
                await store.db.reposts.count_documents(
                    {"user_id": feed.json()["items"][0]["reposted_by"]["id"]}
                )
                == 0
            )

            random = await alice.get("/api/v1/shows/random")
            daily = await alice.get("/api/v1/shows/of-the-day")
            assert random.status_code == daily.status_code == 200
            assert random.json()["show"]["id"] == show["id"]
            assert daily.json()["show"]["id"] == show["id"]
            assert daily.json()["reason"] == "editorial_selection"


async def test_persona_recommendations_and_artist_dashboard(settings, store, show):
    app = create_app(settings, engine_override=object())
    async with app.router.lifespan_context(app):
        async with (
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as fan,
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as artist,
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as visitor,
        ):
            await store.put(
                "shows",
                {"id": "another-show"},
                Show(
                    id="another-show",
                    title="Another Cartoon",
                    genres=["Adventure"],
                ).model_dump(mode="json"),
            )
            await _register(fan, "persona@example.test")
            await _register(artist, "artist-dashboard@example.test", "artist")
            await _register(visitor, "visitor@example.test")
            artist_id = (await artist.get("/api/v1/auth/me")).json()["user"]["id"]
            artwork = await artist.post(
                "/api/v1/me/artworks",
                json={
                    "title": "Space hero",
                    "description": "A drawing.",
                    "image_url": "https://example.test/space.png",
                    "show_ids": [show["id"]],
                    "status": "published",
                },
            )
            artwork_id = artwork.json()["id"]
            review = await fan.put(
                f"/api/v1/shows/{show['id']}/review",
                json={"rating": 10, "comment": "Bright colors and kind characters."},
            )
            assert review.status_code == 200
            await fan.post(f"/api/v1/me/watchlist/{show['id']}")

            async def fake_json(system, payload, **kwargs):
                if "nostalgia persona from" in system:
                    return {
                        "title": "The Gentle Adventurer",
                        "description": "You love warm stories about friendship.",
                        "favorite_themes": ["friendship", "adventure"],
                        "recommendation_style": "Colorful ensemble adventures.",
                    }
                return {
                    "recommendations": [
                        {"show_id": "another-show", "reason": "It shares the adventurous tone."}
                    ]
                }

            app.state.services.claude.json = fake_json
            persona = await fan.post("/api/v1/me/persona/generate?language=en")
            assert persona.status_code == 200
            assert (await fan.get("/api/v1/me/persona")).json()["title"] == "The Gentle Adventurer"
            recommendations = await fan.post(
                "/api/v1/me/recommendations",
                json={"request": "Something adventurous", "language": "en"},
            )
            assert recommendations.status_code == 200
            assert recommendations.json()["recommendations"][0]["show"]["id"] == "another-show"

            await visitor.get(f"/api/v1/artists/{artist_id}")
            await visitor.get(f"/api/v1/artists/{artist_id}")
            await visitor.get("/api/v1/shows?q=SpongeBob")
            await visitor.post(f"/api/v1/content/artwork/{artwork_id}/likes")
            await visitor.post(
                f"/api/v1/content/artwork/{artwork_id}/comments", json={"text": "Wonderful art!"}
            )
            dashboard = await artist.get("/api/v1/me/artist/dashboard")
            assert dashboard.status_code == 200
            data = dashboard.json()
            assert data["profile_views"] == 2
            assert data["artworks"][0]["like_count"] == 1
            assert data["artworks"][0]["comment_count"] == 1
            assert data["artworks"][0]["search_count_30d"] >= 1
            assert data["artworks"][0]["recent_comments"][0]["text"] == "Wonderful art!"
