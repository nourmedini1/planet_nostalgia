"""Jazzmine memory interfaces backed by MongoDB + Qdrant + OpenRouter.

Jazzmine 0.1.42's bundled Rust memory accepts local ONNX models only. These
public-interface adapters let its native agent, summarizer and flow selector use
remote embeddings, while preserving per-user filtering and fenced writes.
"""

import json

from qdrant_client import models as qm

from .catalog import stable_id
from .context import current_run, mutation_guard
from .models import now
from .runs import redact


def condition(key, value):
    return qm.FieldCondition(key=key, match=qm.MatchValue(value=value))


class VectorMemory:
    def __init__(self, store, semantic, kind):
        self.store, self.semantic, self.kind = store, semantic, kind
        self.client = semantic.client
        namespace = semantic.embeddings.namespace if semantic.embeddings else "local_v1"
        self.collection = "pn_" + kind + "_" + namespace

    async def initialize(self):
        if not await self.client.collection_exists(self.collection):
            await self.client.create_collection(
                self.collection,
                vectors_config=qm.VectorParams(size=self.semantic.dimensions, distance=qm.Distance.COSINE),
            )

    async def save(self, key, text, payload):
        vectors = await self.semantic.encode([redact(text)])
        payload = json.loads(redact(json.dumps(payload, default=str)))
        record = {"id": key, "text": redact(text), "payload": payload, "updated_at": now()}
        async with mutation_guard(current_run.get()):
            await self.store.put(self.kind, {"id": key}, record)
            await self.client.upsert(
                self.collection, [qm.PointStruct(id=key, vector=vectors[0], payload=payload)]
            )

    async def rebuild(self):
        await self.initialize()
        rows = await self.store.many(self.kind, limit=100000)
        for row in rows:
            await self.save(row["id"], row["text"], row["payload"])
        return len(rows)


class EpisodicMemory(VectorMemory):
    def __init__(self, store, semantic):
        super().__init__(store, semantic, "episodic_memory")

    async def memorize(self, **data):
        ctx = current_run.get()
        if ctx:
            ctx.check()
            if data["user_id"] != ctx.user_id or data["conversation_id"] != ctx.conversation_id:
                raise PermissionError("Memory ownership mismatch")
        key = stable_id(
            f"episode:{data['user_id']}:{data['agent_id']}:{data['conversation_id']}:{data['start_index']}:{data['end_index']}"
        )
        await self.save(key, data["short_summary"] + "\n" + data["long_summary"], {"id": key, **data})

    async def recall(
        self,
        query,
        user_id,
        agent_id,
        conversation_id,
        same_conversation_limit=3,
        previous_conversation_limit=2,
        **kwargs,
    ):
        ctx = current_run.get()
        if ctx:
            ctx.check()
            if ctx.user_id != user_id or ctx.conversation_id != conversation_id:
                raise PermissionError("Memory ownership mismatch")
        vector = (await self.semantic.encode([query]))[0]
        shared = [condition("user_id", user_id), condition("agent_id", agent_id)]
        output = {}
        for same, limit, label in (
            (True, same_conversation_limit, "same_conversation"),
            (False, previous_conversation_limit, "previous_conversations"),
        ):
            if limit <= 0:
                output[label] = []
                continue
            conv = condition("conversation_id", conversation_id)
            filter_ = qm.Filter(must=shared + ([conv] if same else []), must_not=[] if same else [conv])
            hits = await self.client.query_points(
                self.collection, query=vector, query_filter=filter_, limit=limit, with_payload=True
            )
            output[label] = [{**hit.payload, "score": hit.score} for hit in hits.points]
        if ctx:
            ctx.check()
        return output


class ProceduralMemory(VectorMemory):
    def __init__(self, store, semantic):
        super().__init__(store, semantic, "flow_memory")

    async def memorize(self, embedding_text, **data):
        await self.save(data["flow_id"], embedding_text, data)

    async def update_memory(self, **data):
        await self.memorize(**data)

    async def list_flows(self, agent_id):
        rows, _ = await self.client.scroll(
            self.collection,
            scroll_filter=qm.Filter(must=[condition("agent_id", agent_id)]),
            limit=100,
            with_payload=True,
        )
        return [r.payload for r in rows]

    async def delete_flow(self, flow_id):
        await self.client.delete(self.collection, qm.PointIdsList(points=[flow_id]))
        await self.store.db[self.kind].delete_one({"id": flow_id})

    async def recall(self, query, agent_id, top_k=3, **kwargs):
        vector = (await self.semantic.encode([query]))[0]
        hits = await self.client.query_points(
            self.collection,
            query=vector,
            query_filter=qm.Filter(must=[condition("agent_id", agent_id)]),
            limit=top_k,
            with_payload=True,
        )
        return [{**hit.payload, "score": hit.score} for hit in hits.points]
