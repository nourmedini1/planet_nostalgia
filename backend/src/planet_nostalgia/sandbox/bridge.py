"""This is the only application helper mounted inside generated-code sandboxes."""

import httpx
from pathlib import Path


async def invoke(name: str, arguments: dict, capability: str):
    # Authentication is injected locally by the supervisor for this container.
    # The model supplies only a harmless placeholder, never the bearer token.
    capability = Path("/workspace/.planet-run-capability").read_text()
    transport = httpx.AsyncHTTPTransport(uds="/run/planet-gateway/api.sock")
    async with httpx.AsyncClient(
        transport=transport, base_url="http://planet-gateway", timeout=110
    ) as client:
        response = await client.post(
            f"/tools/{name}", json={"arguments": arguments}, headers={"Authorization": f"Bearer {capability}"}
        )
    if response.status_code != 200:
        return {"success": False, "message": "The tool request was rejected or this run ended."}
    result = response.json()
    return {"success": result["ok"], "message": (result.get("error") or {}).get("message"), "data": result}
