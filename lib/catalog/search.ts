import { db } from "../db"
import { semanticSearch } from "../vectors"
import { projection, unique } from "./records"
import type { Row } from "./providers"

export function normalize(text = "") {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}|ـ/gu, "")
    .replace(/ى/g, "ي")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
}

// Dice similarity of letter pairs tolerates typos and approximated names in any script.
function pairs(name: string) {
  const values = new Set<string>()
  for (let i = 1; i < name.length; i++) values.add(name.slice(i - 1, i + 1))
  return values
}
function similarity(query: string) {
  const q = normalize(query)
  const qp = pairs(q)
  return (name: string) => {
    const n = normalize(name)
    if (!q || !n) return 0
    if (n === q) return 1
    if (q.length < 2 || n.length < 2) return 0
    if (n.startsWith(q + " ") || (q.length > 2 && n.includes(q))) return 0.86
    if (n.length < q.length / 2) return 0
    const np = pairs(n)
    let overlap = 0
    for (const p of np) if (qp.has(p)) overlap++
    return (2 * overlap) / (np.size + qp.size)
  }
}

export function matchesFilters(show: Row, filters: Row = {}) {
  for (const [key, field] of Object.entries({
    genre: "genres",
    network: "networks",
    country: "countries",
    broadcast_country: "broadcast_countries",
    language: "languages",
  })) {
    if (filters[key] && !show[field]?.some((value: string) => normalize(value) === normalize(filters[key])))
      return false
  }
  if (filters.adult !== undefined && filters.adult !== show.adult) return false
  const year = Number(show.first_air_date?.slice(0, 4))
  if (filters.year_from && (!year || year < filters.year_from)) return false
  if (filters.year_to && (!year || year > filters.year_to)) return false
  return true
}

export async function searchCatalog(
  query: string,
  filters: Row = {},
  limit = 20,
  offset = 0,
  signal?: AbortSignal,
  clues?: Row,
) {
  const store = await db()
  const q = normalize(query)
  const words = unique(q.split(" "))
  const titles = similarity(clues?.title || q)
  const names = similarity(clues?.character_name || q)
  const ratings = new Map<string, number>()
  if (filters.min_rating) {
    const scores = await store
      .collection("reviews")
      .aggregate([
        { $match: { is_test: { $ne: true } } },
        { $group: { _id: "$show_id", avg: { $avg: "$rating" } } },
      ])
      .toArray()
    for (const score of scores) ratings.set(score._id, score.avg)
  }
  const shows = await store.collection("shows").find({}, { projection }).toArray()
  const selected = shows.filter(
    (show) =>
      matchesFilters(show, filters) &&
      (!filters.min_rating || (ratings.get(show.id) ?? 0) >= filters.min_rating),
  )
  const byShow = new Map<string, Row[]>()
  if (q) {
    const cast = store
      .collection("characters")
      .find(
        { show_id: { $in: selected.map((s) => s.id) } },
        { projection: { name: 1, show_id: 1, description: 1, aliases: 1, traits: 1 } },
      )
    for await (const char of cast) {
      const group = byShow.get(char.show_id) || []
      group.push(char)
      byShow.set(char.show_id, group)
    }
  }
  const dense = new Map<string, { show_id: string; score: number; character_id?: string; kind?: string }>()
  if (q && process.env.OPENROUTER_API_KEY) {
    try {
      const hits = await semanticSearch(query, 60, signal)
      for (const hit of hits)
        if ((dense.get(hit.show_id)?.score ?? 0) < hit.score) dense.set(hit.show_id, hit)
    } catch {
      signal?.throwIfAborted()
    }
  }
  signal?.throwIfAborted()
  const ranked = selected
    .map((show) => {
      const chars = byShow.get(show.id) ?? []
      const characterNames = chars.flatMap((char) => [char.name, ...(char.aliases || [])])
      const aliases = Object.values<string[]>(show.aliases ?? {}).flat()
      const title = Math.max(...[show.title, show.original_title, ...aliases].filter(Boolean).map(titles))
      const character = Math.max(0, ...characterNames.filter(Boolean).map(names))
      const body = normalize(
        [
          ...Object.values(show.descriptions ?? {}),
          ...characterNames,
          ...chars.flatMap((c) => [c.description, ...(c.traits || []).map((t: Row) => t.text)]),
        ].join(" "),
      )
      const vocabulary = new Set(body.split(" "))
      const overlap = words.filter((w) => vocabulary.has(w)).length / Math.max(1, words.length)
      const semantic = dense.get(show.id)
      const supporting_clues: string[] = [],
        conflicting_clues: string[] = []
      let score = Math.max(title, character * 0.95, overlap * 0.76, (semantic?.score || 0) * 0.93)
      if (title >= 0.75) supporting_clues.push("Title or translated alias")
      if (character >= 0.7) supporting_clues.push("Similar character name")
      else if (clues?.character_name && chars.length) conflicting_clues.push("Character name unconfirmed")
      if (overlap >= 0.35) supporting_clues.push("Synopsis or character details")
      if (semantic && semantic.score > 0.45)
        supporting_clues.push(
          semantic.kind === "character_image" ? "Visual similarity (inferred)" : "Related plot or character",
        )
      if (clues?.network && show.networks?.some((n: string) => similarity(clues.network)(n) >= 0.75)) {
        supporting_clues.push("Broadcast network")
        score += 0.05
      }
      if (clues?.watched_year && Number(show.first_air_date?.slice(0, 4)) > clues.watched_year + 1) {
        conflicting_clues.push("Premiere after remembered year")
        score *= 0.6
      }
      return {
        show,
        score: Math.min(1, score),
        supporting_clues,
        conflicting_clues,
        semantic_evidence: semantic,
      }
    })
    // A short title search should not return unrelated shows on a few shared letters.
    .filter((r) => !q || r.score >= (!clues && words.length <= 2 ? 0.48 : 0.25))
    .sort((a, b) => b.score - a.score || a.show.title.localeCompare(b.show.title))
  const best = ranked[0]?.score ?? 0
  const rows = !clues && q && best >= 0.65 ? ranked.filter((r) => r.score >= best - 0.2) : ranked
  const unclear =
    !!(q || clues) &&
    (!q ||
      best < 0.6 ||
      (words.length < 2 && best < 0.95) ||
      (rows.length > 1 && best - rows[1].score < 0.06))
  return {
    results: rows.slice(offset, offset + limit),
    total: rows.length,
    needs_clarification: unclear,
    follow_up: unclear ? "What do you remember about the main character?" : null,
    retrieval: dense.size ? "hybrid" : "lexical",
  }
}

export async function recommend(show: Row, signal?: AbortSignal) {
  const text = Object.values(show.descriptions ?? {})
    .join(" ")
    .slice(0, 2000)
  const rows = await searchCatalog(text, {}, 100, 0, signal, {})
  const results = rows.results
    .filter((item) => item.show.id !== show.id)
    .map((item) => {
      const common = (show.genres ?? []).filter((g: string) => item.show.genres?.includes(g))
      const reasons = [...item.supporting_clues]
      if (common.length) reasons.unshift("Shared genres: " + common.join(", "))
      return { ...item, score: item.score + Math.min(0.18, common.length * 0.06), reasons }
    })
    .filter((item) => item.reasons.length)
    .sort((a, b) => b.score - a.score)
  return { results: results.slice(0, 5) }
}
