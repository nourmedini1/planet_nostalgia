import { createHash } from "node:crypto"
import { setTimeout as wait } from "node:timers/promises"
import { v5 } from "uuid"
import { qdrant } from "./qdrant"
import { db } from "./db"
import { catalogImage } from "./claude"
import { fail } from "./http"

const sha = (value: string) => createHash("sha256").update(value).digest("hex")
const model = process.env.OPENROUTER_EMBEDDING_MODEL || "google/gemini-embedding-2"
const size = Number(process.env.EMBEDDING_DIMENSIONS || 768)
const namespace = sha(model + ":" + size + ":v1").slice(0, 12)
const prefix = process.env.VECTOR_PREFIX || "pn_"
export const catalog = prefix + "catalog_" + namespace,
  memory = prefix + "episodic_memory_" + namespace
const deadline = (ms: number, s?: AbortSignal) =>
  AbortSignal.any([AbortSignal.timeout(ms), ...(s ? [s] : [])])
type Row = Record<string, any>

export async function embed(value: string, signal?: AbortSignal, image = false, cache = false) {
  const input = image ? { content: [{ type: "image_url", image_url: { url: catalogImage(value) } }] } : value
  const key = "embedding:" + namespace + ":" + sha(JSON.stringify(input))
  const mongo = cache ? (await db()).collection("cache") : null
  const hit = await mongo?.findOne({ key })
  if (hit?.value?.length === size) return hit.value as number[]
  if (!process.env.OPENROUTER_API_KEY) fail(503, "Embeddings are unavailable.")
  for (let attempt = 0; ; attempt++) {
    const res = await fetch("https://openrouter.ai/api/v1/embeddings", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + process.env.OPENROUTER_API_KEY,
        "Content-Type": "application/json",
        "X-Title": "Planet Nostalgia",
      },
      body: JSON.stringify({ model, input: [input], dimensions: size, encoding_format: "float" }),
      signal: deadline(30000, signal),
    })
    if ((res.status === 429 || res.status >= 500) && attempt < 2) {
      await wait(500 * (attempt + 1), undefined, { signal })
      continue
    }
    if (!res.ok) fail(502, "Embedding request failed (" + res.status + ").")
    const { data } = await res.json()
    const vec: number[] = data?.[0]?.embedding
    if (
      data?.length !== 1 ||
      data[0].index !== 0 ||
      !Array.isArray(vec) ||
      vec.length !== size ||
      !vec.every(Number.isFinite) ||
      !Math.hypot(...vec)
    )
      fail(502, "Invalid vector returned.")
    signal?.throwIfAborted()
    await mongo?.updateOne({ key }, { $set: { value: vec, ts: Date.now() / 1000 } }, { upsert: true })
    return vec
  }
}

export async function vectorRequest(
  name: string,
  path = "",
  body?: unknown,
  signal?: AbortSignal,
  method = body ? "POST" : "GET",
) {
  const res = await qdrant("/collections/" + encodeURIComponent(name) + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: deadline(6000, signal),
  })
  if (res.status === 404 || (method === "PUT" && res.status === 409)) return null
  if (!res.ok) fail(503, "Vector storage unavailable.")
  return (await res.json()).result
}
async function upsert(name: string, points: Row[], signal?: AbortSignal) {
  if (!points.length) return
  if (!(await vectorRequest(name, "", undefined, signal)))
    await vectorRequest(name, "", { vectors: { size, distance: "Cosine" } }, signal, "PUT")
  await vectorRequest(name, "/points?wait=true", { points }, signal, "PUT")
}
export async function indexShow(show: Row, characters: Row[], signal?: AbortSignal, images = false) {
  const entries: Row[] = []
  const add = (text: string, character_id?: string) => entries.push({ text, kind: "text", character_id })
  const descriptions = show.descriptions || {}
  for (const d of new Set([
    descriptions.en,
    descriptions.fr,
    descriptions.ar,
    Object.values(descriptions).find(Boolean),
  ]))
    if (d) add(show.title + ". " + d)
  for (const c of characters)
    if (c.description || c.traits?.length)
      add(
        [show.title, c.name, c.description, ...(c.traits || []).map((t: Row) => t.text)]
          .filter(Boolean)
          .join(". "),
        c.id,
      )
  if (!entries.length) add(show.title)
  if (images)
    for (const c of characters
      .filter((c) => c.images?.some((i: Row) => i.kind === "character" && i.url))
      .slice(0, Number(process.env.MAX_IMAGES_PER_SHOW || 20))) {
      const portrait = c.images?.find((i: Row) => i.kind === "character")
      if (portrait)
        entries.push({
          kind: "character_image",
          url: portrait.url,
          character_id: c.id,
          source_id: portrait.source_id,
        })
    }
  const points = []
  for (const [i, item] of entries.entries()) {
    const vector = await embed(item.url || item.text, signal, !!item.url, true)
    points.push({
      id: v5(
        "planet-nostalgia:" + (item.url ? "portrait:" + item.character_id : "chunk:" + show.id + ":" + i),
        v5.URL,
      ),
      vector,
      payload: { ...item, show_id: show.id, revision: show.revision || 1 },
    })
  }
  await upsert(catalog, points, signal)
  // Drop only stale points after successfully replacing this show's vectors.
  const must: Row[] = [{ key: "show_id", match: { value: show.id } }]
  if (!images) must.push({ key: "kind", match: { value: "text" } })
  await vectorRequest(
    catalog,
    "/points/delete?wait=true",
    { filter: { must, must_not: [{ has_id: points.map((p) => p.id) }] } },
    signal,
  )
}
export async function semanticSearch(query: string, limit: number, signal?: AbortSignal) {
  if (!query.trim() || !process.env.OPENROUTER_API_KEY) return []
  const result = await vectorRequest(
    catalog,
    "/points/query",
    { query: await embed(query, signal), limit: Math.max(50, limit), with_payload: true },
    signal,
  )
  const top = new Map<string, { show_id: string; score: number; character_id?: string; kind?: string }>()
  for (const p of result?.points || [])
    if (!top.has(p.payload.show_id)) top.set(p.payload.show_id, { ...p.payload, score: p.score })
  return [...top.values()].slice(0, limit)
}

export async function recall(user_id: string, conversation_id: string, query: string, signal: AbortSignal) {
  if (!process.env.OPENROUTER_API_KEY) return []
  const result = await vectorRequest(
    memory,
    "/points/query",
    {
      query: await embed(query, signal),
      limit: 3,
      score_threshold: 0.65,
      filter: {
        must: [
          { key: "user_id", match: { value: user_id } },
          { key: "conversation_id", match: { value: conversation_id } },
        ],
      },
      with_payload: true,
    },
    signal,
  )
  return (result?.points || [])
    .filter((p: Row) => p.payload.user_id === user_id && p.payload.conversation_id === conversation_id)
    .map((p: Row) => p.payload.short_summary)
}
export async function indexMemory(record: Row, signal?: AbortSignal) {
  await upsert(
    memory,
    [{ id: record.id, vector: await embed(record.text, signal), payload: record.payload }],
    signal,
  )
}
