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

// Judge similarity using show metadata, not accidental overlaps in a long cast list.
// Weight rare shared genres more than tags such as Animation. Keep this useful even
// when only part of the catalog has been embedded.
function terms(text: string) {
  return new Set(
    normalize(text)
      .split(" ")
      .filter((w) => w.length > 3)
      .map((w) => w.replace(/ies$/, "y").replace(/s$/, "")),
  )
}
export function relatedShows(seed: Row, catalog: Row[], themes: string[], semantic: Map<string, number>) {
  const summary = (s: Row) => String(s.descriptions?.en || Object.values(s.descriptions ?? {})[0] || "")
  const wanted = terms(themes.join(" "))
  const seedWords = terms(summary(seed))
  const genres = new Set<string>((seed.genres ?? []).map(normalize))
  const rows = catalog.map((show) => ({
    show,
    words: terms(summary(show)),
    genres: (show.genres ?? []) as string[],
  }))
  const counts = new Map<string, number>()
  for (const row of rows)
    for (const tag of row.genres) counts.set(normalize(tag), (counts.get(normalize(tag)) || 0) + 1)
  return rows
    .filter(({ show }) => show.id !== seed.id && normalize(show.title) !== normalize(seed.title))
    .map(({ show, words, genres: tags }) => {
      const common = tags.filter((tag) => genres.has(normalize(tag)))
      const genreScore = common.reduce(
        (total, tag) => total + Math.log(1 + rows.length / (counts.get(normalize(tag)) || 1)),
        0,
      )
      const vocabulary = terms(tags.join(" ") + " " + summary(show))
      const matched = [...wanted].filter((word) => vocabulary.has(word))
      const shared = [...seedWords].filter((word) => words.has(word))
      const similarity = shared.length / Math.sqrt(Math.max(1, words.size * seedWords.size))
      const dense = semantic.get(show.id) || 0
      const reasons = []
      if (matched.length) reasons.push("Requested themes: " + matched.join(", "))
      if (common.length) reasons.push("Shared genres: " + common.join(", "))
      if (dense > 0.45 || similarity > 0.1) reasons.push("Related plot")
      const score = genreScore + 5 * similarity + 5 * dense + 8 * matched.length
      return { show, score, reasons }
    })
    .filter((r) => r.reasons.length)
    .sort((a, b) => b.score - a.score)
}

export async function recommend(show: Row, signal?: AbortSignal, themes: string[] = [], limit = 5) {
  const query = [themes.join(" "), show.descriptions?.en || Object.values(show.descriptions ?? {})[0]]
    .join(" ")
    .slice(0, 2000)
  const [catalog, hits] = await Promise.all([
    (await db()).collection("shows").find({}, { projection }).toArray(),
    semanticSearch(query, 60, signal).catch(() => []),
  ])
  signal?.throwIfAborted()
  const scores = new Map(hits.map((hit) => [hit.show_id, hit.score] as const))
  const ranked = relatedShows(show, catalog, themes, scores)
  const targeted = ranked.filter((r) => r.reasons.some((reason) => reason.startsWith("Requested themes:")))
  return { results: (targeted.length >= 2 ? targeted : ranked).slice(0, limit) }
}
