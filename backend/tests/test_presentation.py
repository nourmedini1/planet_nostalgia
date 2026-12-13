import asyncio

from planet_nostalgia.models import now
from planet_nostalgia.presentation import public_tool_view, result_cards
from planet_nostalgia.runs import RunSupervisor


def test_diagnostics_are_not_given_to_response_writer():
    payload = {
        "data": {
            "results": [],
            "needs_clarification": True,
            "follow_up": "What happened?",
            "retrieval": "imported on demand",
            "search_scope": "imported_catalog",
            "api_title_queries": ["Some show"],
        },
        "sources": [{"url": "https://example.com"}],
    }
    view = public_tool_view(payload)
    assert view["data"] == {"results": [], "needs_clarification": True, "follow_up": "What happened?"}
    assert view["sources"] == payload["sources"]


async def test_cards_survive_followup_and_stay_on_original_message(settings, store, show):
    class Engine:
        async def chat(self, ctx, text, emit, **kwargs):
            if text == "find it":
                await emit(
                    "tool_result",
                    {"tool": "identify_show", "result": {"ok": True, "data": {"results": [{"show": show}]}}},
                )
            return "A sourced answer."

    await store.insert("conversations", {"id": "c", "user_id": "u", "generation": 0, "created_at": now()})
    supervisor = RunSupervisor(settings, store, Engine())
    try:
        for text in ["find it", "thank you"]:
            run = await supervisor.start("c", "u", text)
            await asyncio.wait_for(supervisor.tasks[run["id"]], 3)
        replies = await store.many("messages", {"role": "assistant"}, sort=[("created_at", 1)])
        assert [card["id"] for card in replies[0]["cards"]] == [show["id"]]
        assert replies[1]["cards"] == []
    finally:
        await supervisor.shutdown()


def test_ruled_out_candidates_do_not_leave_cards():
    def event(rows):
        return {"data": {"tool": "identify_show", "result": {"data": {"results": rows}}}}

    assert result_cards([event([{"show": {"id": "x", "title": "Wrong show"}}]), event([])]) == []
