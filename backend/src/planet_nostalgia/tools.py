import time
from typing import Literal

from pydantic import Field, ValidationError

from .catalog import Catalog
from .claude import Claude
from .community import Community
from .config import Settings
from .context import RunContext, StaleRun, current_run
from .db import Store
from .enrichment import Availability, Enrichment
from .models import Clues, Evidence, Filters, QuizOptions, StrictModel, ToolError, ToolResult, new_id, now
from .providers import ProviderError, Providers
from .quizzes import Quizzes
from .search import Search, SemanticIndex
from .identification import Identification
from .decisions import JevDecisions


class SearchArgs(StrictModel):
    query: str = Field("", max_length=3000)
    filters: Filters = Field(default_factory=Filters)
    limit: int = Field(10, ge=1, le=30)
    offset: int = Field(0, ge=0, le=100000)


class ShowArgs(StrictModel):
    show_id: str


class EpisodeArgs(ShowArgs):
    season: int | None = Field(None, ge=0, le=50)


class ImportArgs(StrictModel):
    provider: Literal["tmdb", "tvmaze", "jikan"]
    external_id: str = Field(pattern=r"^\d+$")


class ResearchArgs(StrictModel):
    query: str = Field(min_length=2, max_length=1000)
    language: Literal["en", "fr", "ar"] = "en"
    country: str | None = Field(None, pattern=r"^[A-Za-z]{2}$")


class UrlArgs(StrictModel):
    url: str = Field(max_length=2000)


class CharacterArgs(StrictModel):
    character_id: str


class AvailabilityArgs(ShowArgs):
    country: str = Field(pattern=r"^[A-Za-z]{2}$")


class OpinionArgs(ShowArgs):
    language: Literal["en", "fr", "ar"] = "en"
    allow_spoilers: bool = False


class QuizArgs(StrictModel):
    quiz_id: str


class AnswerArgs(QuizArgs):
    question_id: str
    option: int = Field(ge=0, le=3, strict=True)


class QuizActionArgs(QuizArgs):
    action: Literal["pause", "resume", "cancel", "finish"]


SCHEMAS = {
    "search_catalog": SearchArgs,
    "discover_shows": ResearchArgs,
    "import_show": ImportArgs,
    "show_details": ShowArgs,
    "show_characters": ShowArgs,
    "show_episodes": EpisodeArgs,
    "identify_show": Clues,
    "research_web": ResearchArgs,
    "read_evidence": UrlArgs,
    "enrich_character": CharacterArgs,
    "where_to_watch": AvailabilityArgs,
    "recommend_shows": ShowArgs,
    "community_opinion": OpinionArgs,
    "create_quiz": QuizOptions,
    "quiz_progress": QuizArgs,
    "answer_quiz": AnswerArgs,
    "quiz_action": QuizActionArgs,
}


class ToolService:
    def __init__(
        self,
        settings: Settings,
        store: Store,
        providers: Providers | None = None,
        semantic: SemanticIndex | None = None,
        claude: Claude | None = None,
    ):
        self.settings, self.store = settings, store
        self.providers = providers or Providers(settings, store)
        self.claude = claude or Claude(settings)
        self.decisions = JevDecisions(settings)
        self.catalog = Catalog(store, self.providers)
        self.semantic = semantic
        self.search = Search(store, semantic)
        self.identification = Identification(self)
        self.quizzes = Quizzes(store, self.catalog, self.claude)
        self.community = Community(store, self.catalog, self.claude)
        self.enrichment = Enrichment(store, self.providers, self.claude)
        self.availability = Availability(self.catalog, self.providers)

    async def close(self):
        await self.providers.close()
        await self.claude.close()
        await self.decisions.close()
        if self.semantic:
            await self.semantic.close()

    async def call(self, name: str, arguments: dict, ctx: RunContext) -> ToolResult:
        start = time.monotonic()
        token = current_run.set(ctx)
        try:
            ctx.check()
            ctx.consume("tool calls", self.settings.max_tool_calls)
            if name not in SCHEMAS:
                raise ProviderError("unknown_tool", "This tool is not registered.")
            args = SCHEMAS[name].model_validate(arguments)
            data = await self._execute(name, args, ctx)
            ctx.check()
            refs = self.collect_sources(data)
            return ToolResult(data=data, sources=refs)
        except ValidationError:
            return ToolResult(
                ok=False,
                error=ToolError(code="invalid_arguments", message="Arguments do not match the tool schema."),
            )
        except ProviderError as exc:
            return ToolResult(
                ok=False, error=ToolError(code=exc.code, message=exc.message, retryable=exc.retryable)
            )
        except StaleRun:
            raise
        except Exception:
            return ToolResult(
                ok=False,
                error=ToolError(
                    code="tool_error",
                    message="This tool could not finish; retry or check the provider status.",
                    retryable=True,
                ),
            )
        finally:
            ctx.telemetry.append(
                {"kind": "tool", "name": name, "duration_ms": round((time.monotonic() - start) * 1000)}
            )
            current_run.reset(token)

    @staticmethod
    def collect_sources(value) -> list[Evidence]:
        refs = {}

        def visit(item):
            if isinstance(item, dict):
                for s in item.get("sources", []):
                    try:
                        ref = Evidence.model_validate(s)
                        refs[ref.id] = ref
                    except ValueError:
                        pass
                for key, v in item.items():
                    if key != "sources":
                        visit(v)
            elif isinstance(item, list):
                for v in item:
                    visit(v)

        visit(value)
        return list(refs.values())[:30]

    async def _execute(self, name, args, ctx):
        if name == "search_catalog":
            return await self.search.find(args.query, args.filters, args.limit, offset=args.offset)
        if name == "discover_shows":
            return await self.catalog.discover(args.query, language=args.language)
        if name == "import_show":
            show = await self.catalog.import_show(args.provider, args.external_id, ctx)
            note = "New records are searchable by title; configure embeddings and run reindex for semantic retrieval."
            if self.semantic and self.settings.configured()["openrouter"]:
                try:
                    await self.semantic.reindex([show["id"]])
                    note = "Text evidence indexed for semantic retrieval. Portraits are indexed with reindex --images or character enrichment."
                except ProviderError as exc:
                    note = "Imported successfully, but semantic indexing is pending: " + exc.code
            return {"show": show, "index_note": note}
        if name == "show_details":
            return await self.catalog.get(args.show_id)
        if name == "show_characters":
            await self.catalog.get(args.show_id)
            return {"characters": await self.store.many("characters", {"show_id": args.show_id}, limit=100)}
        if name == "show_episodes":
            return {"episodes": await self.catalog.episodes(args.show_id, args.season)}
        if name == "identify_show":
            data = await self.identification.find(args, ctx)
            async with ctx.mutation():
                active = await self.store.get(
                    "activities",
                    {
                        "conversation_id": ctx.conversation_id,
                        "user_id": ctx.user_id,
                        "kind": "identify",
                        "status": "active",
                    },
                )
                task_id = active["id"] if active else new_id()
                await self.store.put(
                    "activities",
                    {"id": task_id},
                    {
                        "id": task_id,
                        "user_id": ctx.user_id,
                        "conversation_id": ctx.conversation_id,
                        "kind": "identify",
                        "status": "active",
                        "clues": args.model_dump(),
                        "candidates": data,
                        "updated_at": now(),
                    },
                )
            data["activity_id"] = task_id
            return data
        if name == "research_web":
            ctx.consume("web searches", self.settings.max_search_calls)
            rows = await self.providers.web_search(args.query, args.language, args.country)
            for i, r in enumerate(rows):
                r["sources"] = [
                    Evidence(
                        id=f"web:{ctx.run_id}:{i}:{ctx.counters['web searches']}",
                        provider="serper",
                        url=r["url"],
                        excerpt=r["snippet"],
                        attribution="Search result; verify against the source page.",
                    ).model_dump()
                ]
            return {"results": rows}
        if name == "read_evidence":
            page = await self.providers.fetch_evidence(args.url)
            page["sources"] = [
                Evidence(
                    id="page:" + args.url, provider="web", url=args.url, excerpt=page["text"][:700]
                ).model_dump()
            ]
            return page
        if name == "enrich_character":
            result = await self.enrichment.character(args.character_id, ctx)
            if self.semantic and self.settings.configured()["openrouter"]:
                try:
                    await self.semantic.reindex([result["character"]["show_id"]])
                    await self.semantic.index_character_image(result["character"])
                except ProviderError as exc:
                    result["index_warning"] = exc.code
            return result
        if name == "where_to_watch":
            return await self.availability.get(args.show_id, args.country)
        if name == "recommend_shows":
            return await self.search.recommend(await self.catalog.get(args.show_id))
        if name == "community_opinion":
            return await self.community.summarize(args.show_id, args.language, args.allow_spoilers)
        if name == "create_quiz":
            return {"quiz": await self.quizzes.create(args, ctx)}
        if name in {"quiz_progress", "answer_quiz", "quiz_action"}:
            quiz = await self.quizzes.owned(args.quiz_id, ctx.user_id)
            if quiz["conversation_id"] != ctx.conversation_id:
                raise ProviderError("not_found", "Quiz not found in this conversation.")
            if name == "quiz_progress":
                return {"quiz": self.quizzes.public(quiz)}
            async with ctx.mutation():
                if name == "answer_quiz":
                    return {
                        "quiz": await self.quizzes.answer(
                            args.quiz_id, ctx.user_id, args.question_id, args.option
                        )
                    }
                return {"quiz": await self.quizzes.action(args.quiz_id, ctx.user_id, args.action)}
        raise ProviderError("unknown_tool", "This tool is not registered.")
