"""Small constrained-output contracts; domain validators still verify evidence."""


def obj(**properties):
    return {
        "type": "object",
        "properties": properties,
        "required": list(properties),
        "additionalProperties": False,
    }


STRING = {"type": "string"}
STRINGS = {"type": "array", "items": STRING}
QUIZ = obj(
    questions={
        "type": "array",
        "items": obj(
            question=STRING,
            options=STRINGS,
            correct_index={"type": "integer"},
            explanation=STRING,
            evidence_id=STRING,
            evidence_quote=STRING,
        ),
    }
)
VERIFY = obj(valid={"type": "array", "items": {"type": "boolean"}})
VISION = obj(usable={"type": "boolean"}, traits=STRINGS)
ROUTE = obj(
    action={"type": "string", "enum": ["continue", "switch", "resume", "cancel"]},
    activity_id={"type": ["string", "null"]},
)
COMMUNITY = obj(
    summary=STRING,
    themes={
        "type": "array",
        "items": obj(
            label=STRING,
            sentiment={"type": "string", "enum": ["praise", "criticism", "mixed"]},
            review_ids=STRINGS,
        ),
    },
)
PERSONA = obj(
    title=STRING,
    description=STRING,
    favorite_themes={"type": "array", "items": STRING, "maxItems": 8},
    recommendation_style=STRING,
)
RECOMMENDATIONS = obj(
    recommendations={
        "type": "array",
        "items": obj(show_id=STRING, reason=STRING),
        "minItems": 1,
        "maxItems": 3,
    }
)
SCRIPT = obj(code=STRING)
FLOW_SELECTION = obj(flow_ids=STRINGS)
ENHANCEMENT = obj(
    enhanced_query=STRING,
    sentiment_score={"type": "number"},
    intent=STRING,
    entities={"type": "array", "items": obj(name=STRING, attributes=STRINGS)},
    is_cancellation={"type": "boolean"},
    is_continuation={"type": "boolean"},
)
IDENTIFICATION_PLAN = obj(
    title_queries=STRINGS,
    web_query=STRING,
    precision_query=STRING,
    needs_more_clues={"type": "boolean"},
    follow_up=STRING,
    scene_clues=STRINGS,
    retrieval_terms=STRINGS,
    season_numbers={"type": "array", "items": {"type": "integer"}},
)
IDENTIFICATION_MATCHES = obj(
    matches={
        "type": "array",
        "items": obj(
            candidate_id=STRING,
            fit={"type": "string", "enum": ["strong", "possible"]},
            supporting_clues=STRINGS,
            conflicting_clues=STRINGS,
            evidence_quote=STRING,
            evidence_id=STRING,
            central_clue_support={"type": "string", "enum": ["distinctive", "generic", "contradicted"]},
            scene_support={
                "type": "string",
                "enum": ["supported", "partial", "unverified", "not_applicable"],
            },
        ),
    },
    follow_up=STRING,
)
