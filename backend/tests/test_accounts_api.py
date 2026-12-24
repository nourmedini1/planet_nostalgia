import httpx

from planet_nostalgia.api import create_app


async def test_account_auth_profile_watchlist_and_reviews(settings, store, show):
    app = create_app(settings, engine_override=object())
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            assert (await client.get("/api/v1/shows/" + show["id"])).status_code == 200
            assert (await client.get("/api/v1/me/watchlist")).status_code == 401
            registration = await client.post(
                "/api/v1/auth/register",
                json={
                    "email": " Fan@Example.Test ",
                    "password": "StrongPassword123",
                    "display_name": "  Fan One  ",
                },
            )
            assert registration.status_code == 201
            user = registration.json()["user"]
            assert user["email"] == "fan@example.test"
            assert user["display_name"] == "Fan One"
            assert "password_hash" not in registration.text

            duplicate = await client.post(
                "/api/v1/auth/register",
                json={
                    "email": "fan@example.test",
                    "password": "AnotherPassword123",
                    "display_name": "Duplicate",
                },
            )
            assert duplicate.status_code == 409
            saved = await client.post(f"/api/v1/me/watchlist/{show['id']}")
            assert saved.status_code == 201
            assert (await client.post(f"/api/v1/me/watchlist/{show['id']}")).status_code == 201
            assert len((await client.get("/api/v1/me/watchlist")).json()["items"]) == 1

            review = await client.put(
                f"/api/v1/shows/{show['id']}/review",
                json={"rating": 8, "comment": "Still a favorite."},
            )
            assert review.status_code == 200
            reviews = await client.get(f"/api/v1/shows/{show['id']}/reviews")
            assert reviews.json()["average"] == 8
            assert reviews.json()["reviews"][0]["author"]["display_name"] == "Fan One"

            profile = await client.patch(
                "/api/v1/auth/profile",
                json={"bio": "A lifelong animation fan.", "avatar_url": "https://example.test/avatar.png"},
            )
            assert profile.status_code == 200
            assert profile.json()["user"]["bio"] == "A lifelong animation fan."

            changed = await client.put(
                "/api/v1/auth/password",
                json={"current_password": "StrongPassword123", "new_password": "ChangedPassword456"},
            )
            assert changed.status_code == 200
            assert (await client.get("/api/v1/auth/me")).status_code == 200
            await client.post("/api/v1/auth/logout")
            assert (await client.get("/api/v1/auth/me")).status_code == 401
            assert (await client.post(
                "/api/v1/auth/login",
                json={"email": "fan@example.test", "password": "StrongPassword123"},
            )).status_code == 401
            assert (await client.post(
                "/api/v1/auth/login",
                json={"email": "FAN@example.test", "password": "ChangedPassword456"},
            )).status_code == 200


async def test_artist_drafts_publication_and_ownership(settings, store, show):
    app = create_app(settings, engine_override=object())
    async with app.router.lifespan_context(app):
        async with (
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as artist,
            httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as other,
        ):
            artist_user = await artist.post(
                "/api/v1/auth/register",
                json={
                    "email": "artist@example.test",
                    "password": "ArtistPassword123",
                    "display_name": "Artist",
                    "role": "artist",
                },
            )
            other_user = await other.post(
                "/api/v1/auth/register",
                json={
                    "email": "other@example.test",
                    "password": "OtherPassword123",
                    "display_name": "Other",
                },
            )
            assert artist_user.status_code == other_user.status_code == 201

            created = await artist.post(
                "/api/v1/me/artworks",
                json={
                    "title": "Moonlit sketch",
                    "description": "A fan illustration.",
                    "image_url": "https://example.test/art.png",
                    "show_ids": [show["id"]],
                },
            )
            assert created.status_code == 201
            artwork_id = created.json()["id"]
            assert (await other.get(f"/api/v1/artworks/{artwork_id}")).status_code == 404
            assert (await other.patch(
                f"/api/v1/me/artworks/{artwork_id}", json={"status": "published"}
            )).status_code == 403
            assert (await artist.get("/api/v1/artworks")).json()["items"] == []

            published = await artist.patch(
                f"/api/v1/me/artworks/{artwork_id}", json={"status": "published"}
            )
            assert published.status_code == 200
            assert len((await artist.get("/api/v1/artworks")).json()["items"]) == 1
            artist_id = artist_user.json()["user"]["id"]
            profile = await other.get(f"/api/v1/artists/{artist_id}")
            assert profile.status_code == 200
            assert len(profile.json()["artworks"]) == 1
            assert (await other.delete(f"/api/v1/me/artworks/{artwork_id}")).status_code == 403
