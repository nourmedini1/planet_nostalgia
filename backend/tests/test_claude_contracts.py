import json

import httpx

from jazzmine.core.llm.types import MessagePart
from planet_nostalgia.context import current_run
from planet_nostalgia.jazzmine_adapters import ScriptClaude


async def test_script_contract_keeps_token_local_and_preserves_native_validation(ctx):
    from jazzmine.core.tools.generator import validate_script

    llm = ScriptClaude(api_key="fixture", model="fixture", max_tokens=100)
    await llm.aclient.aclose()
    seen = []

    def respond(request):
        payload = json.loads(request.content)
        seen.append(payload)
        assert ctx.capability not in request.content.decode()
        assert payload["output_config"]["format"]["schema"]["properties"]["code"]["type"] == "string"
        return httpx.Response(
            200,
            json={
                "content": [
                    {
                        "type": "text",
                        "text": json.dumps(
                            {
                                "code": "r = search_catalog(arguments={'query':'Wakfu'}, capability='current_run')\nemit_result(r.to_dict())"
                            }
                        ),
                    }
                ],
                "usage": {"input_tokens": 5, "output_tokens": 10},
                "stop_reason": "end_turn",
            },
        )

    llm.aclient = httpx.AsyncClient(
        base_url="https://api.anthropic.com", transport=httpx.MockTransport(respond)
    )
    marker = current_run.set(ctx)
    try:
        result = await llm.agenerate([MessagePart("user", "Previous accidental token: " + ctx.capability)])
        assert not validate_script(result.text, {"search_catalog"})
        assert ctx.capability not in result.text
        assert len(seen) == 1
    finally:
        current_run.reset(marker)
        await llm.aclient.aclose()
        llm.client.close()


async def test_unstarted_gateway_does_not_remove_another_socket(settings, store):
    from planet_nostalgia.gateway import Gateway
    from planet_nostalgia.runs import RunSupervisor
    from planet_nostalgia.tools import ToolService

    service = ToolService(settings, store)
    gateway = Gateway(service, RunSupervisor(settings, store))
    gateway.directory.mkdir()
    gateway.socket_path.write_text("owned by another instance")
    try:
        await gateway.stop()
        assert gateway.socket_path.exists()
    finally:
        await service.close()


async def test_crashed_sandbox_cleanup_is_scoped_to_exact_gateway():
    from types import SimpleNamespace
    from planet_nostalgia.jazzmine_adapters import CancellablePool

    class Container:
        def __init__(self, source, image="jazzmine-sandbox-planet:fixture"):
            self.attrs = {
                "Config": {"Image": image},
                "Mounts": [{"Source": source, "Destination": "/run/planet-gateway"}],
            }
            self.removed = False

        def remove(self, force):
            self.removed = force

    own, other, unrelated = (
        Container("/test/owned"),
        Container("/test/other"),
        Container("/test/owned", "other-app:latest"),
    )
    pool = CancellablePool.__new__(CancellablePool)
    pool.owner_path = "/test/owned"
    pool._docker = SimpleNamespace(containers=SimpleNamespace(list=lambda **kwargs: [own, other, unrelated]))
    assert await pool.cleanup_stale() == 1
    assert own.removed and not other.removed and not unrelated.removed


async def test_native_selector_uses_constrained_output_and_array_adapter():
    from jazzmine.core.flows.selector import SELECTOR_SYSTEM_PROMPT
    from planet_nostalgia.jazzmine_adapters import PlanetClaude

    llm = PlanetClaude(api_key="fixture", model="fixture")
    await llm.aclient.aclose()

    def response(request):
        payload = json.loads(request.content)
        assert "flow_ids" in payload["output_config"]["format"]["schema"]["properties"]
        return httpx.Response(
            200,
            json={
                "content": [{"type": "text", "text": '{"flow_ids":["identify-flow"]}'}],
                "usage": {"input_tokens": 1, "output_tokens": 1},
            },
        )

    llm.aclient = httpx.AsyncClient(
        base_url="https://api.anthropic.com", transport=httpx.MockTransport(response)
    )
    try:
        result = await llm.agenerate(
            [MessagePart("system", SELECTOR_SYSTEM_PROMPT), MessagePart("user", "Three teenage spies")]
        )
        assert json.loads(result.text) == ["identify-flow"]
    finally:
        await llm.aclient.aclose()
        llm.client.close()


async def test_structured_truncation_retries_once_with_room_for_thinking(settings, monkeypatch):
    from types import SimpleNamespace
    from pydantic import SecretStr
    from planet_nostalgia.claude import Claude
    from planet_nostalgia.response_schemas import ROUTE

    settings.anthropic_api_key = SecretStr("fixture")
    client = Claude(settings)
    budgets = []

    async def create(**kwargs):
        budgets.append(kwargs["max_tokens"])
        return SimpleNamespace(
            stop_reason="max_tokens" if len(budgets) == 1 else "end_turn",
            content=[
                SimpleNamespace(
                    type="text",
                    text='{"action":' if len(budgets) == 1 else '{"action":"switch","activity_id":null}',
                )
            ],
        )

    monkeypatch.setattr(client.client.messages, "create", create)
    try:
        assert await client.json("Route", {}, max_tokens=250, schema=ROUTE) == {
            "action": "switch",
            "activity_id": None,
        }
        assert budgets == [1024, 2048]
    finally:
        await client.close()
