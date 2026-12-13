"""Module-level Jazzmine tool definitions; source extraction works inside real sandboxes."""

import json
from jazzmine.core import tool, ToolParameter, ToolResponse
from .tools import SCHEMAS


@tool(
    description="Search the local cartoon catalog. arguments: query, filters (genre,country,language,year_from,year_to,adult,min_rating), limit, offset."
    + "\nJSON schema: "
    + json.dumps(SCHEMAS["search_catalog"].model_json_schema()),
    parameters=[
        ToolParameter("arguments", "dict", "Operation arguments matching the JSON schema.", required=True),
        ToolParameter(
            "capability",
            "str",
            "Use run_capability from explicit context; never show it to the user.",
            required=True,
        ),
    ],
    dependencies=["httpx==0.28.1"],
    secrets=[],
    sandbox="planet",
)
async def search_catalog(arguments: dict, capability: str) -> ToolResponse:
    import sys

    if "/opt/planet-tools" not in sys.path:
        sys.path.insert(0, "/opt/planet-tools")
    from bridge import invoke

    return ToolResponse(**(await invoke("search_catalog", arguments, capability)))


@tool(
    description="Search the full external API catalogs by TITLE or alias, not plot description. Returns synopses and sources. For plot clues use identify_show. arguments: query, language, optional country."
    + "\nJSON schema: "
    + json.dumps(SCHEMAS["discover_shows"].model_json_schema()),
    parameters=[
        ToolParameter("arguments", "dict", "Operation arguments matching the JSON schema.", required=True),
        ToolParameter(
            "capability",
            "str",
            "Use run_capability from explicit context; never show it to the user.",
            required=True,
        ),
    ],
    dependencies=["httpx==0.28.1"],
    secrets=[],
    sandbox="planet",
)
async def discover_shows(arguments: dict, capability: str) -> ToolResponse:
    import sys

    if "/opt/planet-tools" not in sys.path:
        sys.path.insert(0, "/opt/planet-tools")
    from bridge import invoke

    return ToolResponse(**(await invoke("discover_shows", arguments, capability)))


@tool(
    description="Import a verified animated series candidate. arguments: provider (tmdb,tvmaze,jikan), external_id."
    + "\nJSON schema: "
    + json.dumps(SCHEMAS["import_show"].model_json_schema()),
    parameters=[
        ToolParameter("arguments", "dict", "Operation arguments matching the JSON schema.", required=True),
        ToolParameter(
            "capability",
            "str",
            "Use run_capability from explicit context; never show it to the user.",
            required=True,
        ),
    ],
    dependencies=["httpx==0.28.1"],
    secrets=[],
    sandbox="planet",
)
async def import_show(arguments: dict, capability: str) -> ToolResponse:
    import sys

    if "/opt/planet-tools" not in sys.path:
        sys.path.insert(0, "/opt/planet-tools")
    from bridge import invoke

    return ToolResponse(**(await invoke("import_show", arguments, capability)))


@tool(
    description="Get sourced show details. arguments: show_id."
    + "\nJSON schema: "
    + json.dumps(SCHEMAS["show_details"].model_json_schema()),
    parameters=[
        ToolParameter("arguments", "dict", "Operation arguments matching the JSON schema.", required=True),
        ToolParameter(
            "capability",
            "str",
            "Use run_capability from explicit context; never show it to the user.",
            required=True,
        ),
    ],
    dependencies=["httpx==0.28.1"],
    secrets=[],
    sandbox="planet",
)
async def show_details(arguments: dict, capability: str) -> ToolResponse:
    import sys

    if "/opt/planet-tools" not in sys.path:
        sys.path.insert(0, "/opt/planet-tools")
    from bridge import invoke

    return ToolResponse(**(await invoke("show_details", arguments, capability)))


@tool(
    description="Get character names, character portraits and separate voice-actor information. arguments: show_id."
    + "\nJSON schema: "
    + json.dumps(SCHEMAS["show_characters"].model_json_schema()),
    parameters=[
        ToolParameter("arguments", "dict", "Operation arguments matching the JSON schema.", required=True),
        ToolParameter(
            "capability",
            "str",
            "Use run_capability from explicit context; never show it to the user.",
            required=True,
        ),
    ],
    dependencies=["httpx==0.28.1"],
    secrets=[],
    sandbox="planet",
)
async def show_characters(arguments: dict, capability: str) -> ToolResponse:
    import sys

    if "/opt/planet-tools" not in sys.path:
        sys.path.insert(0, "/opt/planet-tools")
    from bridge import invoke

    return ToolResponse(**(await invoke("show_characters", arguments, capability)))


@tool(
    description="Get episode metadata. arguments: show_id, optional season. Beware spoilers."
    + "\nJSON schema: "
    + json.dumps(SCHEMAS["show_episodes"].model_json_schema()),
    parameters=[
        ToolParameter("arguments", "dict", "Operation arguments matching the JSON schema.", required=True),
        ToolParameter(
            "capability",
            "str",
            "Use run_capability from explicit context; never show it to the user.",
            required=True,
        ),
    ],
    dependencies=["httpx==0.28.1"],
    secrets=[],
    sandbox="planet",
)
async def show_episodes(arguments: dict, capability: str) -> ToolResponse:
    import sys

    if "/opt/planet-tools" not in sys.path:
        sys.path.insert(0, "/opt/planet-tools")
    from bridge import invoke

    return ToolResponse(**(await invoke("show_episodes", arguments, capability)))


@tool(
    description="Identify from plot/character/event clues using external catalog APIs and local evidence. Verifies provider synopses and imports supported matches automatically, even outside the seed catalog. Call this FIRST for identification. arguments: description, character_name, appearance, title, network, watched_year, filters. Supply accumulated clues, not just the last message."
    + "\nJSON schema: "
    + json.dumps(SCHEMAS["identify_show"].model_json_schema()),
    parameters=[
        ToolParameter("arguments", "dict", "Operation arguments matching the JSON schema.", required=True),
        ToolParameter(
            "capability",
            "str",
            "Use run_capability from explicit context; never show it to the user.",
            required=True,
        ),
    ],
    dependencies=["httpx==0.28.1"],
    secrets=[],
    sandbox="planet",
)
async def identify_show(arguments: dict, capability: str) -> ToolResponse:
    import sys

    if "/opt/planet-tools" not in sys.path:
        sys.path.insert(0, "/opt/planet-tools")
    from bridge import invoke

    return ToolResponse(**(await invoke("identify_show", arguments, capability)))


@tool(
    description="Research missing cartoon information via Serper. arguments: query, language (en,fr,ar), optional country."
    + "\nJSON schema: "
    + json.dumps(SCHEMAS["research_web"].model_json_schema()),
    parameters=[
        ToolParameter("arguments", "dict", "Operation arguments matching the JSON schema.", required=True),
        ToolParameter(
            "capability",
            "str",
            "Use run_capability from explicit context; never show it to the user.",
            required=True,
        ),
    ],
    dependencies=["httpx==0.28.1"],
    secrets=[],
    sandbox="planet",
)
async def research_web(arguments: dict, capability: str) -> ToolResponse:
    import sys

    if "/opt/planet-tools" not in sys.path:
        sys.path.insert(0, "/opt/planet-tools")
    from bridge import invoke

    return ToolResponse(**(await invoke("research_web", arguments, capability)))


@tool(
    description="Read a bounded page from an approved evidence host. arguments: url."
    + "\nJSON schema: "
    + json.dumps(SCHEMAS["read_evidence"].model_json_schema()),
    parameters=[
        ToolParameter("arguments", "dict", "Operation arguments matching the JSON schema.", required=True),
        ToolParameter(
            "capability",
            "str",
            "Use run_capability from explicit context; never show it to the user.",
            required=True,
        ),
    ],
    dependencies=["httpx==0.28.1"],
    secrets=[],
    sandbox="planet",
)
async def read_evidence(arguments: dict, capability: str) -> ToolResponse:
    import sys

    if "/opt/planet-tools" not in sys.path:
        sys.path.insert(0, "/opt/planet-tools")
    from bridge import invoke

    return ToolResponse(**(await invoke("read_evidence", arguments, capability)))


@tool(
    description="Describe visible appearance from an available character portrait. arguments: character_id. Visual inference is not canonical fact."
    + "\nJSON schema: "
    + json.dumps(SCHEMAS["enrich_character"].model_json_schema()),
    parameters=[
        ToolParameter("arguments", "dict", "Operation arguments matching the JSON schema.", required=True),
        ToolParameter(
            "capability",
            "str",
            "Use run_capability from explicit context; never show it to the user.",
            required=True,
        ),
    ],
    dependencies=["httpx==0.28.1"],
    secrets=[],
    sandbox="planet",
)
async def enrich_character(arguments: dict, capability: str) -> ToolResponse:
    import sys

    if "/opt/planet-tools" not in sys.path:
        sys.path.insert(0, "/opt/planet-tools")
    from bridge import invoke

    return ToolResponse(**(await invoke("enrich_character", arguments, capability)))


@tool(
    description="Get regional viewing availability and a TMDB watch link. arguments: show_id,country (ISO two letters). Ask for country if unknown."
    + "\nJSON schema: "
    + json.dumps(SCHEMAS["where_to_watch"].model_json_schema()),
    parameters=[
        ToolParameter("arguments", "dict", "Operation arguments matching the JSON schema.", required=True),
        ToolParameter(
            "capability",
            "str",
            "Use run_capability from explicit context; never show it to the user.",
            required=True,
        ),
    ],
    dependencies=["httpx==0.28.1"],
    secrets=[],
    sandbox="planet",
)
async def where_to_watch(arguments: dict, capability: str) -> ToolResponse:
    import sys

    if "/opt/planet-tools" not in sys.path:
        sys.path.insert(0, "/opt/planet-tools")
    from bridge import invoke

    return ToolResponse(**(await invoke("where_to_watch", arguments, capability)))


@tool(
    description="Recommend sourced similar series. arguments: show_id."
    + "\nJSON schema: "
    + json.dumps(SCHEMAS["recommend_shows"].model_json_schema()),
    parameters=[
        ToolParameter("arguments", "dict", "Operation arguments matching the JSON schema.", required=True),
        ToolParameter(
            "capability",
            "str",
            "Use run_capability from explicit context; never show it to the user.",
            required=True,
        ),
    ],
    dependencies=["httpx==0.28.1"],
    secrets=[],
    sandbox="planet",
)
async def recommend_shows(arguments: dict, capability: str) -> ToolResponse:
    import sys

    if "/opt/planet-tools" not in sys.path:
        sys.path.insert(0, "/opt/planet-tools")
    from bridge import invoke

    return ToolResponse(**(await invoke("recommend_shows", arguments, capability)))


@tool(
    description="Summarize only Planet Nostalgia reviews with counts and citations. arguments: show_id, language, allow_spoilers (default false)."
    + "\nJSON schema: "
    + json.dumps(SCHEMAS["community_opinion"].model_json_schema()),
    parameters=[
        ToolParameter("arguments", "dict", "Operation arguments matching the JSON schema.", required=True),
        ToolParameter(
            "capability",
            "str",
            "Use run_capability from explicit context; never show it to the user.",
            required=True,
        ),
    ],
    dependencies=["httpx==0.28.1"],
    secrets=[],
    sandbox="planet",
)
async def community_opinion(arguments: dict, capability: str) -> ToolResponse:
    import sys

    if "/opt/planet-tools" not in sys.path:
        sys.path.insert(0, "/opt/planet-tools")
    from bridge import invoke

    return ToolResponse(**(await invoke("community_opinion", arguments, capability)))


@tool(
    description="Create and verify a quiz; returns only its current question. arguments: show_id,count (default 5),difficulty,language,spoiler_mode (premise or through_episode),season,episode. Collect progress before through_episode."
    + "\nJSON schema: "
    + json.dumps(SCHEMAS["create_quiz"].model_json_schema()),
    parameters=[
        ToolParameter("arguments", "dict", "Operation arguments matching the JSON schema.", required=True),
        ToolParameter(
            "capability",
            "str",
            "Use run_capability from explicit context; never show it to the user.",
            required=True,
        ),
    ],
    dependencies=["httpx==0.28.1"],
    secrets=[],
    sandbox="planet",
)
async def create_quiz(arguments: dict, capability: str) -> ToolResponse:
    import sys

    if "/opt/planet-tools" not in sys.path:
        sys.path.insert(0, "/opt/planet-tools")
    from bridge import invoke

    return ToolResponse(**(await invoke("create_quiz", arguments, capability)))


@tool(
    description="Read a quiz's current question and score. arguments: quiz_id."
    + "\nJSON schema: "
    + json.dumps(SCHEMAS["quiz_progress"].model_json_schema()),
    parameters=[
        ToolParameter("arguments", "dict", "Operation arguments matching the JSON schema.", required=True),
        ToolParameter(
            "capability",
            "str",
            "Use run_capability from explicit context; never show it to the user.",
            required=True,
        ),
    ],
    dependencies=["httpx==0.28.1"],
    secrets=[],
    sandbox="planet",
)
async def quiz_progress(arguments: dict, capability: str) -> ToolResponse:
    import sys

    if "/opt/planet-tools" not in sys.path:
        sys.path.insert(0, "/opt/planet-tools")
    from bridge import invoke

    return ToolResponse(**(await invoke("quiz_progress", arguments, capability)))


@tool(
    description="Submit an answer exactly as chosen by the user. arguments: quiz_id,question_id,option (0..3). Never answer for the user."
    + "\nJSON schema: "
    + json.dumps(SCHEMAS["answer_quiz"].model_json_schema()),
    parameters=[
        ToolParameter("arguments", "dict", "Operation arguments matching the JSON schema.", required=True),
        ToolParameter(
            "capability",
            "str",
            "Use run_capability from explicit context; never show it to the user.",
            required=True,
        ),
    ],
    dependencies=["httpx==0.28.1"],
    secrets=[],
    sandbox="planet",
)
async def answer_quiz(arguments: dict, capability: str) -> ToolResponse:
    import sys

    if "/opt/planet-tools" not in sys.path:
        sys.path.insert(0, "/opt/planet-tools")
    from bridge import invoke

    return ToolResponse(**(await invoke("answer_quiz", arguments, capability)))


@tool(
    description="Pause,resume,cancel,or finish a quiz only at the user's request. arguments: quiz_id,action."
    + "\nJSON schema: "
    + json.dumps(SCHEMAS["quiz_action"].model_json_schema()),
    parameters=[
        ToolParameter("arguments", "dict", "Operation arguments matching the JSON schema.", required=True),
        ToolParameter(
            "capability",
            "str",
            "Use run_capability from explicit context; never show it to the user.",
            required=True,
        ),
    ],
    dependencies=["httpx==0.28.1"],
    secrets=[],
    sandbox="planet",
)
async def quiz_action(arguments: dict, capability: str) -> ToolResponse:
    import sys

    if "/opt/planet-tools" not in sys.path:
        sys.path.insert(0, "/opt/planet-tools")
    from bridge import invoke

    return ToolResponse(**(await invoke("quiz_action", arguments, capability)))


TOOLS = [
    search_catalog,
    discover_shows,
    import_show,
    show_details,
    show_characters,
    show_episodes,
    identify_show,
    research_web,
    read_evidence,
    enrich_character,
    where_to_watch,
    recommend_shows,
    community_opinion,
    create_quiz,
    quiz_progress,
    answer_quiz,
    quiz_action,
]
