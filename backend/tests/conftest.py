import asyncio
import secrets
from uuid import uuid4

import pytest
from pymongo.errors import ServerSelectionTimeoutError

from planet_nostalgia.config import Settings
from planet_nostalgia.context import RunContext
from planet_nostalgia.db import Store
from planet_nostalgia.models import Show, Evidence


@pytest.fixture
def settings(tmp_path):
    return Settings(
        _env_file=None, mongo_db="planet_test_" + uuid4().hex, agent_mode="catalog", runtime_dir=tmp_path
    )


@pytest.fixture
async def store(settings):
    value = Store(settings)
    try:
        await value.initialize()
    except ServerSelectionTimeoutError as exc:
        await value.close()
        pytest.skip("Test MongoDB unavailable: " + type(exc).__name__)
    yield value
    await value.client.drop_database(settings.mongo_db)
    await value.close()


@pytest.fixture
def ctx():
    return RunContext("run-1", "conv-1", "user-1", 1, "pnr_" + secrets.token_urlsafe(24), asyncio.Lock())


@pytest.fixture
async def show(store):
    obj = Show(
        id="spongebob",
        title="SpongeBob SquarePants",
        aliases={"fr": ["Bob l'éponge"], "ar": ["سبونج بوب"]},
        descriptions={"en": "A yellow sponge works at an underwater restaurant."},
        genres=["Comedy"],
        languages=["en"],
        countries=["US"],
        first_air_date="1999-05-01",
        networks=["Nickelodeon"],
        sources=[
            Evidence(
                id="fixture:spongebob",
                provider="test",
                url="https://www.tvmaze.com/shows/713/spongebob-squarepants",
                kind="test_fixture",
                excerpt="A yellow sponge works at an underwater restaurant.",
            )
        ],
    )
    data = obj.model_dump(mode="json")
    await store.put("shows", {"id": data["id"]}, data)
    return data
