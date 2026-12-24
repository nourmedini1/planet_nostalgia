from datetime import UTC, datetime
from typing import Any, Literal
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, HttpUrl


def now() -> str:
    return datetime.now(UTC).isoformat()


def new_id() -> str:
    return str(uuid4())


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Evidence(StrictModel):
    id: str
    provider: str
    url: str
    retrieved_at: str = Field(default_factory=now)
    attribution: str = ""
    kind: Literal["source", "visual_inference", "community", "test_fixture"] = "source"
    excerpt: str = ""


class Image(StrictModel):
    url: HttpUrl
    kind: Literal["poster", "backdrop", "character", "actor"]
    source_id: str


class Show(StrictModel):
    id: str = Field(default_factory=new_id)
    title: str
    original_title: str | None = None
    aliases: dict[str, list[str]] = Field(default_factory=dict)
    descriptions: dict[str, str] = Field(default_factory=dict)
    external_ids: dict[str, str] = Field(default_factory=dict)
    genres: list[str] = Field(default_factory=list)
    countries: list[str] = Field(default_factory=list)
    broadcast_countries: list[str] = Field(default_factory=list)
    languages: list[str] = Field(default_factory=list)
    networks: list[str] = Field(default_factory=list)
    first_air_date: str | None = None
    end_date: str | None = None
    status: str | None = None
    adult: bool | None = None
    daily_featured: bool = False
    images: list[Image] = Field(default_factory=list)
    sources: list[Evidence] = Field(default_factory=list)
    updated_at: str = Field(default_factory=now)
    revision: int = 1
    community_revision: int = 0


class Character(StrictModel):
    id: str = Field(default_factory=new_id)
    show_id: str
    name: str
    aliases: list[str] = Field(default_factory=list)
    description: str | None = None
    images: list[Image] = Field(default_factory=list)
    traits: list[dict[str, Any]] = Field(default_factory=list)
    external_ids: dict[str, str] = Field(default_factory=dict)
    voice_actors: list[dict[str, Any]] = Field(default_factory=list)
    sources: list[Evidence] = Field(default_factory=list)


class ShowCard(StrictModel):
    id: str
    title: str
    original_title: str | None = None
    aliases: dict[str, list[str]] = Field(default_factory=dict)
    descriptions: dict[str, str] = Field(default_factory=dict)
    images: list[Image] = Field(default_factory=list)
    first_air_date: str | None = None
    genres: list[str] = Field(default_factory=list)
    countries: list[str] = Field(default_factory=list)
    broadcast_countries: list[str] = Field(default_factory=list)
    languages: list[str] = Field(default_factory=list)
    adult: bool | None = None
    sources: list[Evidence] = Field(default_factory=list)


class PublicQuestion(StrictModel):
    id: str
    question: str
    options: list[str] = Field(min_length=4, max_length=4)


class QuizResult(StrictModel):
    id: str
    conversation_id: str
    show_id: str
    status: Literal["active", "paused", "cancelled", "completed", "finished"]
    answered: int = Field(ge=0)
    total: int = Field(ge=1)
    score: int = Field(ge=0)
    question: PublicQuestion | None
    last_feedback: dict | None


class Filters(StrictModel):
    genre: str | None = None
    country: str | None = Field(None, min_length=2, max_length=2)
    broadcast_country: str | None = Field(None, min_length=2, max_length=2)
    language: str | None = Field(
        None,
        description="Explicitly requested original SHOW language restriction, never the conversation language or a remembered dub. Leave null unless the user asks for this filter.",
    )
    year_from: int | None = Field(None, ge=1900, le=2100)
    year_to: int | None = Field(None, ge=1900, le=2100)
    adult: bool | None = None
    min_rating: float | None = Field(None, ge=1, le=10)


class Clues(StrictModel):
    description: str = Field("", max_length=3000)
    character_name: str | None = Field(None, max_length=150)
    appearance: str | None = Field(None, max_length=500)
    title: str | None = Field(None, max_length=200)
    network: str | None = Field(None, max_length=100)
    # Viewing decade is a soft clue: reruns need not match a show's release year.
    watched_year: int | None = Field(None, ge=1900, le=2100)
    filters: Filters = Field(default_factory=Filters)


class ToolError(StrictModel):
    code: str
    message: str
    retryable: bool = False


class ToolResult(StrictModel):
    ok: bool = True
    data: Any = None
    sources: list[Evidence] = Field(default_factory=list)
    fetched_at: str = Field(default_factory=now)
    error: ToolError | None = None


class ReviewInput(StrictModel):
    rating: int = Field(ge=1, le=10, strict=True)
    comment: str = Field("", max_length=4000)
    language: Literal["en", "fr", "ar"] = "en"
    contains_spoilers: bool = False


class QuizOptions(StrictModel):
    show_id: str
    count: int = Field(5, ge=1, le=10)
    difficulty: Literal["easy", "medium", "hard"] = "medium"
    language: Literal["en", "fr", "ar"] = "en"
    spoiler_mode: Literal["premise", "through_episode"] = "premise"
    season: int | None = Field(None, ge=0, le=50)
    episode: int | None = Field(None, ge=1)


class QuizQuestion(StrictModel):
    id: str = Field(default_factory=new_id)
    question: str = Field(min_length=5, max_length=500)
    options: list[str] = Field(min_length=4, max_length=4)
    correct_index: int = Field(ge=0, le=3, strict=True)
    explanation: str = Field(min_length=5, max_length=1000)
    evidence_id: str
    evidence_quote: str = Field(min_length=8, max_length=700)


class RunEvent(StrictModel):
    run_id: str
    seq: int
    kind: Literal[
        "started", "progress", "tool_result", "message", "completed", "paused", "cancelled", "failed"
    ]
    data: dict[str, Any] = Field(default_factory=dict)
    at: str = Field(default_factory=now)
