import argparse
import asyncio
import json
import os
from pathlib import Path

from .catalog import normalize
from .config import ROOT, Settings
from .db import Store
from .demo_seed import DEMO_ACCOUNTS, ensure_local_database, seed_demo_data
from .models import now
from .providers import ProviderError
from .search import SemanticIndex
from .tools import ToolService


async def seed(services: ToolService, limit: int):
    records = json.loads((Path(__file__).parent / "data/seed_titles.json").read_text())[:limit]
    provider = "tmdb" if services.settings.configured()["tmdb"] else "tvmaze"
    gate = asyncio.Semaphore(3)
    report = []

    async def one(record):
        async with gate:
            checkpoint = "seed:" + provider + ":" + record["query"]
            try:
                raw = await services.providers.search(record["query"], provider)
                exact = [
                    r
                    for r in raw
                    if normalize(r.get("name", r.get("title", ""))) == normalize(record["query"])
                ]
                if record.get("year"):
                    exact = [
                        r
                        for r in exact
                        if str(r.get("first_air_date", r.get("premiered")) or "").startswith(
                            str(record["year"])
                        )
                    ]
                if len(exact) != 1:
                    result = {
                        **record,
                        "status": "needs_review",
                        "candidate_count": len(exact),
                        "candidates": [
                            {
                                "id": r["id"],
                                "name": r.get("name"),
                                "date": r.get("first_air_date", r.get("premiered")),
                            }
                            for r in raw[:5]
                        ],
                    }
                else:
                    show = await services.catalog.import_show(provider, str(exact[0]["id"]))
                    result = {**record, "status": "imported", "show_id": show["id"]}
            except ProviderError as exc:
                result = {**record, "status": "failed", "error": exc.code}
            await services.store.put(
                "checkpoints", {"key": checkpoint}, {"key": checkpoint, "at": now(), **result}
            )
            report.append(result)
            print(f"[{len(report)}/{len(records)}] {record['query']}: {result['status']}", flush=True)

    await asyncio.gather(*(one(r) for r in records))
    return {
        "provider": provider,
        "at": now(),
        "results": report,
        "imported": sum(r["status"] == "imported" for r in report),
        "requested": len(records),
    }


async def execute(args):
    settings = Settings()
    demo_password = None
    if args.command == "seed-demo":
        ensure_local_database(settings)
        demo_password = os.environ.get("PLANET_DEMO_PASSWORD")
        if not demo_password:
            raise ValueError("Set PLANET_DEMO_PASSWORD before running seed-demo.")
    os.environ.setdefault("HF_HOME", str(settings.model_dir / "huggingface"))
    store = Store(settings)
    await store.initialize()
    semantic = SemanticIndex(settings, store)
    services = ToolService(settings, store, semantic=semantic)
    try:
        if args.command == "seed":
            result = await seed(services, args.limit)
        elif args.command == "seed-demo":
            result = await seed_demo_data(store, os.environ["PLANET_DEMO_PASSWORD"])
        elif args.command == "import":
            result = await services.catalog.import_show(args.provider, args.external_id)
        elif args.command == "reindex":
            result = {
                "indexed_chunks": await semantic.reindex(include_images=args.images),
                "embedding_backend": settings.embedding_backend,
                "collection": semantic.COLLECTION,
                "at": now(),
            }
        elif args.command == "reindex-memory":
            from .memory import EpisodicMemory, ProceduralMemory

            result = {
                "episodes": await EpisodicMemory(store, semantic).rebuild(),
                "flows": await ProceduralMemory(store, semantic).rebuild(),
            }
        elif args.command == "doctor":
            result = {
                "mongo": "ok",
                "providers_configured": settings.configured(),
                "catalog_shows": await store.db.shows.count_documents({}),
                "semantic_index": await semantic.ready(),
                "agent_mode": settings.agent_mode,
            }
            if args.live:
                checks = {}
                for name in ("tvmaze", "tmdb", "jikan"):
                    try:
                        rows = await services.providers.search(
                            "SpongeBob" if name != "jikan" else "Naruto", name
                        )
                        checks[name] = {"status": "passed", "results": len(rows)}
                    except ProviderError as exc:
                        checks[name] = {
                            "status": "pending"
                            if exc.code in {"missing_credentials", "disabled"}
                            else "failed",
                            "reason": exc.code,
                        }
                try:
                    checks["claude"] = await services.claude.validate_model()
                except ProviderError as exc:
                    checks["claude"] = {
                        "status": "pending" if exc.code == "missing_credentials" else "failed",
                        "reason": exc.code,
                    }
                try:
                    checks["serper"] = {
                        "status": "passed",
                        "results": len(await services.providers.web_search("Wakfu official characters")),
                    }
                except ProviderError as exc:
                    checks["serper"] = {
                        "status": "pending" if exc.code == "missing_credentials" else "failed",
                        "reason": exc.code,
                    }
                result["live_checks"] = checks
                if services.decisions.enabled:
                    selected = await services.decisions.flow(
                        "I am looking for a cartoon about a robot teenager girl."
                    )
                    checks["jev_routing"] = {
                        "status": "passed" if selected == "identify" else "fallback",
                        "model": settings.jev_model,
                        "selected": selected,
                    }
                if semantic.embeddings:
                    try:
                        portrait = await store.get("characters", {"images.kind": "character"})
                        url = (
                            next((i["url"] for i in portrait["images"] if i["kind"] == "character"), None)
                            if portrait
                            else None
                        )
                        checks["openrouter_embeddings"] = await semantic.embeddings.probe(url)
                    except ProviderError as exc:
                        checks["openrouter_embeddings"] = {
                            "status": "pending" if exc.code == "missing_credentials" else "failed",
                            "reason": exc.code,
                        }
        elif args.command == "evaluate":
            from .evaluation import evaluate

            result = await evaluate(settings, semantic_enabled=not args.lexical)
        elif args.command in {"sandbox-smoke", "tools-smoke"}:
            from .smoke import sandbox_smoke

            result = await sandbox_smoke(settings, services, use_sandbox=args.command == "sandbox-smoke")
        elif args.command == "framework-smoke":
            from .smoke import framework_smoke

            result = await framework_smoke(settings, services, memory_enabled=not args.no_memory)
        else:
            raise ValueError(args.command)
        reports = ROOT / "reports"
        reports.mkdir(exist_ok=True)
        (reports / f"{args.command}.local.json").write_text(
            json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        if args.command == "seed-demo":
            print("Demo account credentials (local testing only):", flush=True)
            for account in DEMO_ACCOUNTS:
                print(f"  {account['email']}", flush=True)
            print(f"  password: {demo_password}", flush=True)
        print(
            json.dumps(
                result if args.command != "seed" else {k: v for k, v in result.items() if k != "results"},
                ensure_ascii=False,
                indent=2,
            )
        )
    finally:
        await services.close()
        await store.close()


def main():
    parser = argparse.ArgumentParser(description="Planet Nostalgia local development tools")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("serve")
    sub.add_parser("seed").add_argument("--limit", type=int, default=100)
    sub.add_parser("seed-demo")
    imp = sub.add_parser("import")
    imp.add_argument("provider", choices=["tvmaze", "tmdb", "jikan"])
    imp.add_argument("external_id")
    sub.add_parser("reindex").add_argument(
        "--images", action="store_true", help="Also embed verified character portraits with OpenRouter"
    )
    sub.add_parser("reindex-memory")
    sub.add_parser("doctor").add_argument("--live", action="store_true")
    sub.add_parser("evaluate").add_argument("--lexical", action="store_true")
    sub.add_parser("sandbox-smoke")
    sub.add_parser("tools-smoke")
    sub.add_parser("framework-smoke").add_argument("--no-memory", action="store_true")
    args = parser.parse_args()
    if args.command == "serve":
        import uvicorn

        settings = Settings()
        uvicorn.run("planet_nostalgia.api:app", host=settings.api_host, port=settings.api_port, workers=1)
    else:
        try:
            asyncio.run(execute(args))
        except ProviderError as exc:
            print(
                json.dumps({"error": {"code": exc.code, "message": exc.message, "retryable": exc.retryable}})
            )
            raise SystemExit(1) from None


if __name__ == "__main__":
    main()
