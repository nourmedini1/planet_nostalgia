from planet_nostalgia.demo_seed import seed_demo_data


async def test_demo_seed_populates_related_collections_once(store):
    password = "NostalgiaDemo123"
    first = await seed_demo_data(store, password)
    second = await seed_demo_data(store, password)

    assert first["inserted"]["shows"] == 3
    assert first["inserted"]["users"] == 2
    assert first["inserted"]["reviews"] == 1
    assert first["inserted"]["artworks"] == 1
    assert first["inserted"]["comments"] == 2
    assert first["inserted"]["likes"] == 2
    assert first["inserted"]["reposts"] == 1
    assert second["inserted"] == {collection: 0 for collection in first["inserted"]}
    assert await store.db.shows.count_documents({"id": {"$regex": "^demo-"}}) == 3
    assert await store.db.users.count_documents({"id": {"$in": ["demo-fan", "demo-artist"]}}) == 2
    assert await store.db.sessions.count_documents({}) == 0
    assert await store.db.comments.count_documents({"target_id": first["artwork_id"]}) == 2
    assert await store.db.search_events.count_documents({"id": "demo-search-event"}) == 1
