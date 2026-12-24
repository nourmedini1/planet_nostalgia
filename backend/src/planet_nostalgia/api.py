import asyncio
import hashlib
import json
import secrets
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta

from fastapi import Cookie, Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import Field

from .auth import Accounts, current_account, create_auth_router
from .config import Settings
from .db import Store
from .discovery import create_discovery_router
from .gateway import Gateway
from .models import Filters, ReviewInput, StrictModel, new_id, now
from .providers import ProviderError
from .personalization import create_personalization_router
from .runs import RunSupervisor
from .search import SemanticIndex
from .presentation import result_cards
from .products import create_products_router
from .social import create_social_router
from .tools import AnswerArgs, QuizActionArgs, ToolService


class MessageInput(StrictModel):
    text: str = Field(min_length=1, max_length=6000)
    resume_activity_id: str | None = None


class ConversationInput(StrictModel):
    title: str = Field("New conversation", max_length=100)


class SDKMessage(StrictModel):
    message: str = Field(min_length=1, max_length=6000)
    conversation_id: str
    user_id: str | None = None  # SDK field; identity always comes from the session cookie.
    explicit_context: list[str] | None = None
    metadata: dict | None = None


def create_app(settings: Settings | None = None, *, engine_override=None):
    settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(app):
        import fcntl

        settings.runtime_dir.mkdir(parents=True, exist_ok=True)
        # A single process owns cancellation and the private gateway in this local prototype.
        lock = (settings.runtime_dir / (settings.mongo_db + ".lock")).open("w")
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            lock.close()
            raise RuntimeError(
                "Another Planet Nostalgia server already owns this database. Run one API worker."
            )
        store = Store(settings)
        semantic = SemanticIndex(settings, store)
        services = ToolService(settings, store, semantic=semantic)
        supervisor = RunSupervisor(settings, store, engine=engine_override)
        gateway = Gateway(services, supervisor)
        engine = None
        try:
            await store.initialize()
            await store.recover()
            if settings.agent_mode == "live" and engine_override is None:
                await gateway.start()
                from .agent import JazzmineEngine

                engine = await JazzmineEngine(settings, services).build()
                supervisor.engine = engine
            app.state.settings, app.state.store = settings, store
            app.state.accounts = Accounts(store)
            app.state.services, app.state.supervisor = services, supervisor
            yield
        finally:
            await supervisor.shutdown()
            if engine:
                await engine.close()
            await gateway.stop()
            await services.close()
            await store.close()
            lock.close()

    app = FastAPI(title="Planet Nostalgia", version="0.1.0", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[settings.public_origin],
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Content-Type", "Last-Event-ID"],
    )

    @app.exception_handler(ProviderError)
    async def provider_error(_request, exc):
        status = {
            "not_found": 404,
            "missing_credentials": 503,
            "agent_not_configured": 503,
            "unavailable": 503,
            "answer_conflict": 409,
            "inactive_quiz": 409,
        }.get(exc.code, 422)
        return JSONResponse(
            status_code=status,
            content={"error": {"code": exc.code, "message": exc.message, "retryable": exc.retryable}},
        )

    app.include_router(create_auth_router(), prefix="/api/v1")
    app.include_router(create_products_router(), prefix="/api/v1")
    app.include_router(create_social_router(), prefix="/api/v1")
    app.include_router(create_personalization_router(), prefix="/api/v1")
    app.include_router(create_discovery_router(), prefix="/api/v1")

    async def session(request: Request, pn_session: str | None = Cookie(None)):
        if not pn_session:
            raise HTTPException(401, "Create a local test session first.")
        found = await request.app.state.store.get(
            "sessions", {"token_hash": hashlib.sha256(pn_session.encode()).hexdigest()}
        )
        if not found or found["expires_at"].replace(tzinfo=UTC) < datetime.now(UTC):
            raise HTTPException(401, "The local test session expired.")
        return found["user_id"]

    @app.post("/api/v1/sessions")
    async def create_session(request: Request, response: Response, pn_session: str | None = Cookie(None)):
        if pn_session:
            try:
                uid = await session(request, pn_session)
                return {"user_id": uid, "mode": "local_test"}
            except HTTPException:
                pass
        token, uid = secrets.token_urlsafe(32), new_id()
        await app.state.store.insert(
            "sessions",
            {
                "token_hash": hashlib.sha256(token.encode()).hexdigest(),
                "user_id": uid,
                "expires_at": datetime.now(UTC) + timedelta(days=7),
            },
        )
        response.set_cookie(
            "pn_session",
            token,
            httponly=True,
            secure=settings.public_origin.startswith("https://"),
            samesite="strict",
            max_age=7 * 86400,
            path="/",
        )
        return {"user_id": uid, "mode": "local_test"}

    @app.get("/api/v1/health")
    async def health():
        await app.state.store.client.admin.command("ping")
        return {
            "status": "ok",
            "agent_mode": settings.agent_mode,
            "agent_ready": app.state.supervisor.engine is not None,
            "routing_backend": "jev_with_claude_fallback"
            if app.state.services.decisions.enabled
            else "claude",
            "providers": settings.configured(),
            "semantic_ready": await app.state.services.semantic.ready(),
        }

    @app.get("/api/v1/shows")
    async def shows(
        q: str = Query("", max_length=3000),
        genre: str | None = None,
        country: str | None = Query(None, min_length=2, max_length=2),
        broadcast_country: str | None = Query(None, min_length=2, max_length=2),
        language: str | None = None,
        year_from: int | None = Query(None, ge=1900, le=2100),
        year_to: int | None = Query(None, ge=1900, le=2100),
        adult: bool | None = None,
        min_rating: float | None = Query(None, ge=1, le=10),
        limit: int = Query(20, ge=1, le=50),
        offset: int = Query(0, ge=0),
    ):
        result = await app.state.services.search.find(
            q,
            Filters(
                genre=genre,
                country=country,
                broadcast_country=broadcast_country,
                language=language,
                year_from=year_from,
                year_to=year_to,
                adult=adult,
                min_rating=min_rating,
            ),
            limit,
            offset=offset,
        )
        if q.strip():
            show_ids = list(
                dict.fromkeys(
                    row["show"]["id"]
                    for row in result.get("results", [])
                    if row.get("show", {}).get("id")
                )
            )
            await app.state.store.insert(
                "search_events", {"show_ids": show_ids, "created_at": now()}
            )
        return result

    @app.get("/api/v1/shows/{show_id}")
    async def show_details(show_id: str):
        return await app.state.services.catalog.get(show_id)

    @app.get("/api/v1/shows/{show_id}/characters")
    async def characters(show_id: str):
        await app.state.services.catalog.get(show_id)
        return {"characters": await app.state.store.many("characters", {"show_id": show_id})}

    @app.get("/api/v1/shows/{show_id}/episodes")
    async def episodes(show_id: str, season: int | None = Query(None, ge=0, le=50)):
        return {"episodes": await app.state.services.catalog.episodes(show_id, season)}

    @app.get("/api/v1/shows/{show_id}/recommendations")
    async def recommendations(show_id: str):
        return await app.state.services.search.recommend(await app.state.services.catalog.get(show_id))

    @app.get("/api/v1/shows/{show_id}/availability")
    async def availability(
        show_id: str, country: str = Query(..., min_length=2, max_length=2)
    ):
        return await app.state.services.availability.get(show_id, country)

    @app.get("/api/v1/shows/{show_id}/reviews")
    async def reviews(show_id: str):
        return await app.state.services.community.evidence(show_id)

    @app.put("/api/v1/shows/{show_id}/review")
    async def review(show_id: str, body: ReviewInput, user: dict = Depends(current_account)):
        result = await app.state.services.community.review(show_id, user["id"], body)
        result["author"] = {
            "id": user["id"],
            "display_name": user["display_name"],
            "avatar_url": user.get("avatar_url"),
        }
        return result

    @app.get("/api/v1/conversations")
    async def conversations(uid=Depends(session)):
        return {
            "conversations": await app.state.store.many(
                "conversations", {"user_id": uid}, sort=[("created_at", -1)]
            )
        }

    @app.post("/api/v1/conversations")
    async def create_conversation(body: ConversationInput, uid=Depends(session)):
        conversation = {
            "id": new_id(),
            "user_id": uid,
            "title": body.title,
            "generation": 0,
            "created_at": now(),
        }
        await app.state.store.insert("conversations", conversation)
        return conversation

    @app.get("/api/v1/conversations/{cid}")
    async def conversation(cid: str, uid=Depends(session)):
        doc = await app.state.supervisor.owned_conversation(cid, uid)
        messages = await app.state.store.many("messages", {"conversation_id": cid}, sort=[("created_at", 1)])
        runs = await app.state.store.many(
            "runs", {"conversation_id": cid}, limit=1, sort=[("created_at", -1)]
        )
        tasks = await app.state.store.many(
            "activities",
            {"conversation_id": cid, "status": {"$in": ["active", "paused"]}},
            sort=[("updated_at", -1)],
        )
        quizzes = await app.state.store.many(
            "quiz_sessions", {"conversation_id": cid, "status": {"$in": ["active", "paused"]}}
        )
        # Older conversations predate persisted attachments; reconstruct their own run only.
        for message in messages:
            if message["role"] != "assistant" or "cards" in message:
                continue
            events = await app.state.store.many(
                "run_events", {"run_id": message["run_id"], "kind": "tool_result"}, sort=[("seq", 1)]
            )
            message["cards"] = result_cards(events)
        suggestions = next((m.get("cards", []) for m in reversed(messages) if m["role"] == "assistant"), [])
        return {
            **doc,
            "messages": messages,
            "latest_run": {k: v for k, v in runs[0].items() if k != "telemetry"} if runs else None,
            "activities": [{"id": t["id"], "kind": "identify", "status": t["status"]} for t in tasks]
            + [{"id": q["id"], "kind": "quiz", "status": q["status"]} for q in quizzes],
            "quizzes": [app.state.services.quizzes.public(q) for q in quizzes],
            "suggestions": suggestions[:5],
        }

    @app.post("/api/v1/conversations/{cid}/messages", status_code=202)
    async def message(cid: str, body: MessageInput, uid=Depends(session)):
        return await app.state.supervisor.start(cid, uid, body.text, resume=body.resume_activity_id)

    @app.post("/api/v1/sdk/chat/stream")
    async def sdk_stream(body: SDKMessage, request: Request, uid=Depends(session)):
        # Small transport adapter for the official Jazzmine TypeScript SDK.
        # Never accept client-supplied explicit context as internal capabilities.
        run = await app.state.supervisor.start(body.conversation_id, uid, body.message)
        rid = run["id"]

        async def stream():
            cursor, answer = 0, ""
            while not await request.is_disconnected():
                app.state.supervisor.changed[rid].clear()
                rows = await app.state.store.many(
                    "run_events", {"run_id": rid, "seq": {"$gt": cursor}}, sort=[("seq", 1)]
                )
                for event in rows:
                    cursor = event["seq"]
                    kind = event["kind"]
                    if kind == "message":
                        answer = event["data"]["text"]
                    elif kind == "completed":
                        payload = {
                            "response": answer,
                            "response_markdown": answer,
                            "message_id": rid,
                            "trace_id": rid,
                            "conversation_id": body.conversation_id,
                            "user_id": uid,
                            "invoked_flows": [],
                            "invoked_tools": [],
                            "errors": [],
                            "turn_number": run["generation"],
                            "is_blocked": False,
                            "latency_ms": 0,
                        }
                        yield "event: done\ndata: " + json.dumps(payload, ensure_ascii=False) + "\n\n"
                        return
                    elif kind in {"failed", "paused", "cancelled"}:
                        yield (
                            "event: error\ndata: "
                            + json.dumps(
                                {
                                    "error": kind,
                                    "detail": event["data"].get("message", "This run was " + kind),
                                }
                            )
                            + "\n\n"
                        )
                        return
                    else:
                        yield "event: intermediate\ndata: " + json.dumps(event, ensure_ascii=False) + "\n\n"
                try:
                    await asyncio.wait_for(app.state.supervisor.changed[rid].wait(), timeout=10)
                except TimeoutError:
                    yield ": keepalive\n\n"

        return StreamingResponse(
            stream(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    @app.get("/api/v1/runs/{rid}")
    async def run(rid: str, uid=Depends(session)):
        return await app.state.supervisor.owned_run(rid, uid)

    @app.post("/api/v1/runs/{rid}/cancel")
    async def cancel(rid: str, uid=Depends(session)):
        return await app.state.supervisor.cancel(rid, uid)

    @app.get("/api/v1/runs/{rid}/events")
    async def events(rid: str, request: Request, after: int = Query(0, ge=0), uid=Depends(session)):
        await app.state.supervisor.owned_run(rid, uid)
        try:
            after = max(after, int(request.headers.get("Last-Event-ID", "0")))
        except ValueError:
            raise HTTPException(400, "Invalid event cursor.")

        async def stream():
            cursor = after
            while not await request.is_disconnected():
                app.state.supervisor.changed[rid].clear()
                rows = await app.state.store.many(
                    "run_events", {"run_id": rid, "seq": {"$gt": cursor}}, sort=[("seq", 1)]
                )
                for event in rows:
                    cursor = event["seq"]
                    yield f"id: {cursor}\nevent: {event['kind']}\ndata: {json.dumps(event, ensure_ascii=False)}\n\n"
                state = await app.state.supervisor.owned_run(rid, uid)
                if state["status"] != "running" and cursor >= state.get("event_seq", 0):
                    return
                try:
                    await asyncio.wait_for(app.state.supervisor.changed[rid].wait(), timeout=10)
                except TimeoutError:
                    yield ": keepalive\n\n"

        return StreamingResponse(
            stream(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    @app.get("/api/v1/quizzes/{qid}")
    async def quiz(qid: str, uid=Depends(session)):
        return app.state.services.quizzes.public(await app.state.services.quizzes.owned(qid, uid))

    @app.post("/api/v1/quizzes/{qid}/answers")
    async def answer(qid: str, body: AnswerArgs, uid=Depends(session)):
        if body.quiz_id != qid:
            raise HTTPException(422, "Quiz ID mismatch.")
        quiz = await app.state.services.quizzes.owned(qid, uid)
        async with app.state.supervisor.commit_locks[quiz["conversation_id"]]:
            return await app.state.services.quizzes.answer(qid, uid, body.question_id, body.option)

    @app.post("/api/v1/quizzes/{qid}/actions")
    async def quiz_action(qid: str, body: QuizActionArgs, uid=Depends(session)):
        if body.quiz_id != qid:
            raise HTTPException(422, "Quiz ID mismatch.")
        quiz = await app.state.services.quizzes.owned(qid, uid)
        async with app.state.supervisor.commit_locks[quiz["conversation_id"]]:
            return await app.state.services.quizzes.action(qid, uid, body.action)

    return app


app = create_app()
