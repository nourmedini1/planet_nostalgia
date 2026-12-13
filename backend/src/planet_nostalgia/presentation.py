"""User-facing tool views and durable show attachments, independent of generated prose."""

INTERNAL_FIELDS = {
    "search_scope",
    "api_title_queries",
    "retrieval",
    "external_candidates",
    "search_matches",
    "provider_errors",
    "warnings",
    "import_note",
    "web_research_used",
    "score_kind",
}


def public_tool_view(value):
    if isinstance(value, dict):
        return {k: public_tool_view(v) for k, v in value.items() if k not in INTERNAL_FIELDS}
    if isinstance(value, list):
        return [public_tool_view(v) for v in value]
    return value


def result_cards(events: list[dict]) -> list[dict]:
    cards = {}
    for event in events:
        payload = event.get("data", {})
        result = payload.get("result", {})
        data = result.get("data") or {}
        if not result.get("ok", True) or not isinstance(data, dict):
            continue
        if payload.get("tool") == "identify_show":
            # A revised clue can rule out every previous candidate in this run.
            cards = {}
        rows = [r["show"] for r in data.get("results", []) if isinstance(r, dict) and r.get("show")]
        if isinstance(data.get("show"), dict):
            rows.append(data["show"])
        elif data.get("id") and data.get("title") and "descriptions" in data:
            rows.append(data)
        for row in rows:
            if row.get("id") and row.get("title"):
                cards[row["id"]] = row
    return list(cards.values())[:5]
