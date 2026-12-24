import asyncio
from urllib.parse import urlsplit

from .auth import RegisterInput, _hash_password, _verify_password
from .config import Settings
from .db import Store
from .models import Evidence, Show, now

DEMO_ACCOUNTS = (
    {
        "id": "demo-fan",
        "email": "demo.fan@planet-nostalgia.local",
        "display_name": "Demo Fan",
        "role": "fan",
    },
    {
        "id": "demo-artist",
        "email": "demo.artist@planet-nostalgia.local",
        "display_name": "Demo Artist",
        "role": "artist",
    },
)


def ensure_local_database(settings: Settings) -> None:
    hostname = urlsplit(settings.mongo_uri.get_secret_value()).hostname
    if hostname not in {"localhost", "127.0.0.1", "::1"}:
        raise ValueError("Demo data can only be seeded into a local MongoDB instance.")


async def _insert_if_missing(store: Store, collection: str, query: dict, document: dict) -> bool:
    if await store.get(collection, query):
        return False
    await store.insert(collection, document)
    return True


async def _ensure_accounts(store: Store, password: str) -> int:
    created = 0
    for account in DEMO_ACCOUNTS:
        registration = RegisterInput(
            email=account["email"],
            password=password,
            display_name=account["display_name"],
            role=account["role"],
        )
        existing = await store.get("users", {"email": registration.email})
        if existing:
            if existing["id"] != account["id"] or existing["role"] != account["role"]:
                raise ValueError(f"Reserved demo email is already used: {registration.email}")
            if not await asyncio.to_thread(_verify_password, password, existing["password_hash"]):
                raise ValueError("Use the same PLANET_DEMO_PASSWORD that was used to seed these accounts.")
            continue
        if await store.get("users", {"id": account["id"]}):
            raise ValueError(f"Reserved demo account ID is already used: {account['id']}")
        timestamp = now()
        await store.insert(
            "users",
            {
                **account,
                "password_hash": await asyncio.to_thread(_hash_password, password),
                "avatar_url": None,
                "bio": "Compte de démonstration local.",
                "created_at": timestamp,
                "updated_at": timestamp,
            },
        )
        created += 1
    return created


async def seed_demo_data(store: Store, password: str) -> dict:
    accounts_created = await _ensure_accounts(store, password)
    fan_id = DEMO_ACCOUNTS[0]["id"]
    artist_id = DEMO_ACCOUNTS[1]["id"]
    timestamp = now()

    shows = [
        Show(
            id="demo-moon-garden",
            title="The Moon Garden",
            original_title="The Moon Garden",
            aliases={"fr": ["Le Jardin de la Lune"]},
            descriptions={
                "en": "Three friends care for a garden that blooms under moonlight.",
                "fr": "Trois amis prennent soin d'un jardin qui fleurit au clair de lune.",
            },
            genres=["Adventure", "Fantasy"],
            countries=["FR"],
            broadcast_countries=["FR"],
            languages=["fr"],
            networks=["Planet Nostalgia Demo"],
            first_air_date="1998-02-14",
            daily_featured=True,
            sources=[
                Evidence(
                    id="demo:moon-garden",
                    provider="demo",
                    url="https://example.invalid/shows/demo-moon-garden",
                    kind="test_fixture",
                    excerpt="Fictional local demo catalog entry.",
                )
            ],
        ),
        Show(
            id="demo-robot-club",
            title="Robots of Maple Street",
            aliases={"fr": ["Les Robots de Maple Street"]},
            descriptions={
                "en": "A neighborhood club builds friendly robots from recycled parts.",
                "fr": "Un club de quartier fabrique des robots amicaux avec des objets recyclés.",
            },
            genres=["Comedy", "Science Fiction"],
            countries=["CA"],
            broadcast_countries=["CA"],
            languages=["en", "fr"],
            networks=["Planet Nostalgia Demo"],
            first_air_date="2003-09-01",
            sources=[
                Evidence(
                    id="demo:robot-club",
                    provider="demo",
                    url="https://example.invalid/shows/demo-robot-club",
                    kind="test_fixture",
                    excerpt="Fictional local demo catalog entry.",
                )
            ],
        ),
        Show(
            id="demo-sea-lanterns",
            title="Lanterns Beneath the Sea",
            aliases={"fr": ["Les Lanternes sous la Mer"]},
            descriptions={
                "en": "A young diver discovers a town illuminated by handmade lanterns.",
                "fr": "Une jeune plongeuse découvre une ville éclairée par des lanternes artisanales.",
            },
            genres=["Adventure", "Family"],
            countries=["JP"],
            broadcast_countries=["JP"],
            languages=["ja"],
            networks=["Planet Nostalgia Demo"],
            first_air_date="2011-04-03",
            sources=[
                Evidence(
                    id="demo:sea-lanterns",
                    provider="demo",
                    url="https://example.invalid/shows/demo-sea-lanterns",
                    kind="test_fixture",
                    excerpt="Fictional local demo catalog entry.",
                )
            ],
        ),
    ]
    inserted = {
        "users": accounts_created,
        "shows": 0,
        "reviews": 0,
        "watchlist": 0,
        "artworks": 0,
        "likes": 0,
        "comments": 0,
        "reposts": 0,
        "personas": 0,
        "search_events": 0,
        "profile_views": 0,
    }
    for show in shows:
        inserted["shows"] += await _insert_if_missing(
            store, "shows", {"id": show.id}, show.model_dump(mode="json")
        )

    review = {
        "id": "demo-review-moon-garden",
        "user_id": fan_id,
        "show_id": "demo-moon-garden",
        "rating": 9,
        "comment": "Une aventure chaleureuse sur l'amitié.",
        "language": "fr",
        "contains_spoilers": False,
        "is_test": False,
        "created_at": timestamp,
        "updated_at": timestamp,
    }
    inserted["reviews"] += await _insert_if_missing(
        store, "reviews", {"user_id": fan_id, "show_id": review["show_id"]}, review
    )

    watchlist_item = {
        "id": "demo-watchlist-robot-club",
        "user_id": fan_id,
        "show_id": "demo-robot-club",
        "created_at": timestamp,
    }
    inserted["watchlist"] += await _insert_if_missing(
        store,
        "watchlist",
        {"user_id": fan_id, "show_id": watchlist_item["show_id"]},
        watchlist_item,
    )

    artwork = {
        "id": "demo-artwork-moon-garden",
        "artist_id": artist_id,
        "title": "Moonlit Garden — concept art",
        "description": "Fictional illustration record for testing the artist APIs.",
        "image_url": "https://example.invalid/images/demo-moon-garden.png",
        "show_ids": ["demo-moon-garden"],
        "status": "published",
        "created_at": timestamp,
        "updated_at": timestamp,
    }
    inserted["artworks"] += await _insert_if_missing(
        store, "artworks", {"id": artwork["id"]}, artwork
    )

    comments = [
        {
            "id": "demo-comment-artwork",
            "user_id": fan_id,
            "target_type": "artwork",
            "target_id": artwork["id"],
            "parent_comment_id": None,
            "text": "J'aime beaucoup les couleurs de cette illustration !",
            "created_at": timestamp,
        },
        {
            "id": "demo-reply-artwork",
            "user_id": artist_id,
            "target_type": "artwork",
            "target_id": artwork["id"],
            "parent_comment_id": "demo-comment-artwork",
            "text": "Merci pour ton commentaire !",
            "created_at": timestamp,
        },
    ]
    for comment in comments:
        inserted["comments"] += await _insert_if_missing(
            store, "comments", {"id": comment["id"]}, comment
        )

    social_records = [
        (
            "likes",
            {"user_id": fan_id, "target_type": "artwork", "target_id": artwork["id"]},
            {
                "id": "demo-like-artwork",
                "user_id": fan_id,
                "target_type": "artwork",
                "target_id": artwork["id"],
                "created_at": timestamp,
            },
        ),
        (
            "likes",
            {"user_id": artist_id, "target_type": "review", "target_id": review["id"]},
            {
                "id": "demo-like-review",
                "user_id": artist_id,
                "target_type": "review",
                "target_id": review["id"],
                "created_at": timestamp,
            },
        ),
        (
            "reposts",
            {"user_id": artist_id, "target_type": "review", "target_id": review["id"]},
            {
                "id": "demo-repost-review",
                "user_id": artist_id,
                "target_type": "review",
                "target_id": review["id"],
                "created_at": timestamp,
            },
        ),
    ]
    for collection, query, document in social_records:
        inserted[collection] += await _insert_if_missing(store, collection, query, document)

    persona = {
        "user_id": fan_id,
        "title": "L'explorateur bienveillant",
        "description": "Tu apprécies les aventures chaleureuses où l'amitié aide à résoudre les mystères.",
        "favorite_themes": ["amitié", "aventure", "créativité"],
        "recommendation_style": "Des histoires optimistes avec des personnages attachants.",
        "language": "fr",
        "source_fingerprint": "demo-seed-v1",
        "updated_at": timestamp,
    }
    inserted["personas"] += await _insert_if_missing(
        store, "personas", {"user_id": fan_id}, persona
    )

    events = [
        (
            "search_events",
            "demo-search-event",
            {"id": "demo-search-event", "show_ids": ["demo-moon-garden"], "created_at": timestamp},
        ),
        (
            "profile_views",
            "demo-profile-view-one",
            {"id": "demo-profile-view-one", "artist_id": artist_id, "created_at": timestamp},
        ),
        (
            "profile_views",
            "demo-profile-view-two",
            {"id": "demo-profile-view-two", "artist_id": artist_id, "created_at": timestamp},
        ),
    ]
    for collection, event_id, event in events:
        inserted[collection] += await _insert_if_missing(store, collection, {"id": event_id}, event)

    return {
        "inserted": inserted,
        "show_ids": [show.id for show in shows],
        "artist_id": artist_id,
        "fan_id": fan_id,
        "artwork_id": artwork["id"],
        "review_id": review["id"],
    }
