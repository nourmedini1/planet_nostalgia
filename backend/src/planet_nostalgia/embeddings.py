"""OpenRouter multimodal embeddings, with model-specific persistent caching.

Text and portrait inputs use the same model and dimensions. They may therefore
be compared in one vector space. This module does not generate images.
"""

import asyncio
import hashlib
import json
import math
import time
from urllib.parse import urlparse

import httpx

from .context import current_run
from .providers import ProviderError


class OpenRouterEmbeddings:
    IMAGE_HOSTS = {"static.tvmaze.com", "cdn.myanimelist.net", "image.tmdb.org", "upload.wikimedia.org"}

    def __init__(self, settings, store, client=None):
        self.settings, self.store = settings, store
        self.model = settings.openrouter_embedding_model
        self.dimensions = settings.embedding_dimensions
        self.namespace = hashlib.sha256(f"{self.model}:{self.dimensions}:v1".encode()).hexdigest()[:12]
        self.client = client or httpx.AsyncClient(timeout=30, follow_redirects=False)
        self.lock = asyncio.Lock()
        self.last_request = 0.0
        self.single_input_only = False

    async def close(self):
        await self.client.aclose()

    def require_key(self):
        if not self.settings.openrouter_api_key.get_secret_value():
            raise ProviderError(
                "missing_credentials", "Configure OPENROUTER_API_KEY for text and image embeddings."
            )

    async def text(self, texts):
        return await self.embed(texts)

    async def images(self, urls):
        for url in urls:
            p = urlparse(url)
            if (
                p.scheme != "https"
                or p.hostname not in self.IMAGE_HOSTS
                or p.username
                or p.password
                or p.port not in (None, 443)
            ):
                raise ProviderError(
                    "unsupported_image", "Embedding images must come from an approved catalog image host."
                )
        return await self.embed([{"content": [{"type": "image_url", "image_url": {"url": u}}]} for u in urls])

    async def embed(self, inputs):
        if not inputs:
            return []
        ctx = current_run.get()
        if ctx:
            ctx.check()
        keys = [
            "embedding:"
            + self.namespace
            + ":"
            + hashlib.sha256(json.dumps(item, ensure_ascii=False, sort_keys=True).encode()).hexdigest()
            for item in inputs
        ]
        output = [await self.store.cache_get(key, 365 * 86400) for key in keys]
        missing = [i for i, value in enumerate(output) if value is None]
        for offset in range(0, len(missing), 16):
            indices = missing[offset : offset + 16]
            vectors = await self._request([inputs[i] for i in indices])
            for index, vector in zip(indices, vectors):
                await self.store.cache_put(keys[index], vector)
                output[index] = vector
        if ctx:
            ctx.check()
        return output

    async def _request(self, inputs):
        self.require_key()
        if self.single_input_only and len(inputs) > 1:
            return [vector for item in inputs for vector in await self._request([item])]
        ctx, start = current_run.get(), time.monotonic()
        if ctx:
            ctx.check()
        if ctx:
            ctx.consume("embedding requests", 30)
        payload = {
            "model": self.model,
            "input": inputs,
            "dimensions": self.dimensions,
            "encoding_format": "float",
        }
        for attempt in range(3):
            async with self.lock:
                delay = 0.2 - (time.monotonic() - self.last_request)
                if delay > 0:
                    await asyncio.sleep(delay)
                self.last_request = time.monotonic()
            try:
                response = await self.client.post(
                    "https://openrouter.ai/api/v1/embeddings",
                    json=payload,
                    headers={
                        "Authorization": "Bearer " + self.settings.openrouter_api_key.get_secret_value(),
                        "X-Title": "Planet Nostalgia",
                    },
                )
            except (httpx.TimeoutException, httpx.NetworkError) as exc:
                if attempt == 2:
                    raise ProviderError(
                        "embedding_unavailable", "OpenRouter embeddings did not respond.", True
                    ) from exc
                await asyncio.sleep(0.5 * 2**attempt)
                continue
            if response.status_code == 429 or response.status_code >= 500:
                if attempt == 2:
                    raise ProviderError(
                        "embedding_unavailable", "OpenRouter embeddings are temporarily unavailable.", True
                    )
                await asyncio.sleep(min(2**attempt, 4))
                continue
            if response.status_code in {401, 402, 403}:
                raise ProviderError(
                    "embedding_auth", "OpenRouter rejected the key or the account has insufficient credits."
                )
            if response.status_code >= 400:
                # Some policy-compliant Gemini endpoints accept one input only.
                # Splitting a batch preserves the account's privacy policy; never
                # override ZDR or data-collection restrictions to obtain routing.
                try:
                    error = response.json().get("error", {})
                    metadata = error.get("metadata", {})
                    batch_filtered = any(
                        "batch" in str(step.get("step", "")).lower()
                        for step in metadata.get("routing_funnel", [])
                    )
                except (ValueError, AttributeError, TypeError):
                    batch_filtered = False
                if response.status_code == 404 and len(inputs) > 1 and batch_filtered:
                    self.single_input_only = True
                    return [vector for item in inputs for vector in await self._request([item])]
                raise ProviderError(
                    "embedding_request",
                    "OpenRouter rejected the embedding model, dimensions, or input format.",
                )
            try:
                data = response.json()
                rows = sorted(data["data"], key=lambda x: x["index"])
                if [r["index"] for r in rows] != list(range(len(inputs))):
                    raise ValueError("Missing or duplicate embedding index")
                vectors = []
                for row in rows:
                    vector = row["embedding"]
                    if len(vector) != self.dimensions or any(
                        type(v) not in (int, float) or not math.isfinite(v) for v in vector
                    ):
                        raise ValueError("Invalid dimensions or values")
                    norm = math.sqrt(sum(v * v for v in vector))
                    if norm == 0:
                        raise ValueError("Zero vector")
                    vectors.append([v / norm for v in vector])
            except (ValueError, TypeError, KeyError) as exc:
                raise ProviderError(
                    "invalid_embedding", "OpenRouter returned malformed embeddings.", True
                ) from exc
            if ctx:
                ctx.check()
                usage = data.get("usage", {})
                ctx.telemetry.append(
                    {
                        "kind": "embedding",
                        "model": self.model,
                        "inputs": len(inputs),
                        "total_tokens": usage.get("total_tokens"),
                        "cost": usage.get("cost"),
                        "duration_ms": round((time.monotonic() - start) * 1000),
                    }
                )
            return vectors
        raise ProviderError("embedding_unavailable", "OpenRouter embeddings are unavailable.", True)

    async def probe(self, image_url=None):
        text = await self.text(["A blue cartoon robot cat", "Un chat robot bleu", "قط آلي أزرق"])
        result = {
            "status": "passed",
            "model": self.model,
            "dimensions": len(text[0]),
            "text_inputs": len(text),
            "image_input": "pending: no verified character portrait available",
        }
        if image_url:
            images = await self.images([image_url])
            result["image_input"] = "passed"
            result["cross_modal_similarity"] = round(sum(a * b for a, b in zip(text[0], images[0])), 5)
        return result
