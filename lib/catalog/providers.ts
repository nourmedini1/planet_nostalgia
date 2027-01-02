import { createHash } from "node:crypto"
import { setTimeout as wait } from "node:timers/promises"
import { db } from "../db"
import { fail } from "../http"

const bases = {
  tvmaze: "https://api.tvmaze.com",
  tmdb: "https://api.themoviedb.org/3",
  jikan: "https://api.jikan.moe/v4",
  serper: "https://google.serper.dev",
  wikidata: "https://www.wikidata.org/w/api.php",
}
export type Provider = "tvmaze" | "tmdb" | "jikan"
export type Row = Record<string, any>
const sites = new Set([
  "en.wikipedia.org",
  "fr.wikipedia.org",
  "ar.wikipedia.org",
  "www.wikidata.org",
  "www.tvmaze.com",
  "www.themoviedb.org",
  "myanimelist.net",
  "www.nick.com",
  "www.cartoonnetwork.com",
  "www.disney.com",
  "www.bbc.co.uk",
  "www.pbs.org",
])
const imageSites = new Set([
  "static.tvmaze.com",
  "cdn.myanimelist.net",
  "image.tmdb.org",
  "upload.wikimedia.org",
])

export function approvedUrl(value: string, image = false) {
  try {
    const u = new URL(value)
    return (
      u.protocol === "https:" &&
      !u.port &&
      !u.username &&
      !u.password &&
      (image ? imageSites : sites).has(u.hostname)
    )
  } catch {
    return false
  }
}

export function plain(value?: string) {
  return (value || "")
    .replace(/<(script|style|nav|form|header|footer)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]{1,2000}>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;|\s+/g, " ")
    .trim()
}

export function source(provider: string, id: string, url: string, text?: string) {
  const names: Record<string, string> = {
    tvmaze: "TVmaze — CC BY-SA",
    tmdb: "TMDB",
    jikan: "MyAnimeList via Jikan (unofficial)",
    wikidata: "Wikidata — CC0",
    serper: "Search snippet, verify on the original page",
  }
  return {
    id: provider + ":" + id,
    provider,
    url,
    retrieved_at: new Date().toISOString(),
    attribution: names[provider] ?? provider,
    kind: "source",
    excerpt: plain(text).slice(0, 700),
  }
}

export async function cached<T>(
  key: string,
  seconds: number,
  signal: AbortSignal | undefined,
  fn: () => Promise<T>,
): Promise<T> {
  const cache = (await db()).collection("cache")
  const item = await cache.findOne({ key, ts: { $gte: Date.now() / 1000 - seconds } })
  signal?.throwIfAborted()
  if (item) return item.value
  const value = await fn()
  signal?.throwIfAborted()
  await cache.updateOne({ key }, { $set: { ts: Date.now() / 1000, value } }, { upsert: true })
  return value
}

const nextRequest = new Map<string, number>()
async function fetchBounded(
  provider: string,
  url: string,
  signal?: AbortSignal,
  headers: Record<string, string> = {},
  body?: string,
) {
  const page = provider === "web"
  const timeout = Number(process.env.PROVIDER_TIMEOUT_SECONDS || 12) * 1000
  for (let attempt = 0; attempt < 3; attempt++) {
    const slot = Math.max(nextRequest.get(provider) ?? 0, Date.now())
    nextRequest.set(provider, slot + (provider === "jikan" ? 1050 : 550))
    await wait(Math.max(0, slot - Date.now()), undefined, { signal })
    const timer = AbortSignal.timeout(timeout)
    try {
      const response = await fetch(url, {
        method: body ? "POST" : "GET",
        redirect: "manual",
        cache: "no-store",
        body,
        headers: { "User-Agent": "PlanetNostalgia/1.0 (school project)", ...headers },
        signal: signal ? AbortSignal.any([timer, signal]) : timer,
      })
      if (response.status === 429 || response.status >= 500) {
        await response.body?.cancel()
        if (attempt === 2) fail(503, "This source is temporarily unavailable.")
        await wait(Math.min(4000, Number(response.headers.get("retry-after") || 1) * 1000), undefined, {
          signal,
        })
        continue
      }
      if (
        !response.ok ||
        !response.body ||
        (page && !response.headers.get("content-type")?.includes("text/html"))
      ) {
        await response.body?.cancel()
        fail(response.status === 404 ? 404 : 502, "The source could not provide this information.")
      }
      const reader = response.body.getReader()
      const chunks: Uint8Array[] = []
      let size = 0
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        size += value.length
        if (size > (page ? 1_000_000 : 9_000_000)) {
          await reader.cancel()
          fail(502, "The source exceeded the reading limit.")
        }
        chunks.push(value)
      }
      const text = Buffer.concat(chunks).toString()
      if (page) return text
      try {
        return JSON.parse(text)
      } catch {
        fail(502, "The source returned invalid data.")
      }
    } catch (error) {
      signal?.throwIfAborted()
      if (!timer.aborted && !(error instanceof TypeError)) throw error
      if (attempt === 2) fail(503, "The source did not respond in time.")
    }
  }
  fail(503, "The source is temporarily unavailable.")
}

export const digest = (value: string) => createHash("sha256").update(value).digest("hex")

export async function providerRequest(
  provider: keyof typeof bases,
  path: string,
  signal?: AbortSignal,
  params: Record<string, string> = {},
  ttl = 3600,
  payload?: Row,
) {
  if (provider === "jikan" && process.env.ENABLE_JIKAN !== "true") fail(400, "Anime enrichment is disabled.")
  const headers: Record<string, string> = {}
  if (provider === "tmdb") {
    if (!process.env.TMDB_READ_TOKEN) fail(503, "TMDB is not configured.")
    headers.Authorization = "Bearer " + process.env.TMDB_READ_TOKEN
  } else if (provider === "serper") {
    if (!process.env.SERPER_API_KEY) fail(503, "Web search is not configured.")
    headers["X-API-KEY"] = process.env.SERPER_API_KEY
    headers["Content-Type"] = "application/json"
  }
  const url = new URL(bases[provider] + path)
  url.search = new URLSearchParams(params).toString()
  if (url.origin !== new URL(bases[provider]).origin) fail(400, "Unknown source.")
  const body = payload && JSON.stringify(payload)
  return cached(provider + ":" + digest(url.href + (body || "")), ttl, signal, () =>
    fetchBounded(provider, url.href, signal, headers, body),
  )
}

export async function webSearch(query: string, signal?: AbortSignal, language = "en", country?: string) {
  const data = await providerRequest("serper", "/search", signal, {}, 3600, {
    q: query.slice(0, 1000),
    num: 5,
    hl: language,
    gl: country?.toLowerCase(),
  })
  return (data.organic || [])
    .filter((r: Row) => /^https:\/\//.test(r.link))
    .slice(0, 5)
    .map((r: Row) => ({
      title: r.title,
      url: r.link,
      snippet: plain(r.snippet).slice(0, 700),
      sources: [source("serper", digest(r.link), r.link, r.snippet)],
    }))
}

export async function readEvidence(url: string, signal?: AbortSignal) {
  if (!approvedUrl(url)) fail(400, "This website cannot be opened for evidence.")
  return cached("page:" + digest(url), 86_400, signal, async () => {
    const html = await fetchBounded("web", url, signal)
    const text = plain(html).slice(0, 8000)
    return {
      url,
      title: plain(html.match(/<title>(.*?)<\/title>/i)?.[1]),
      text,
      sources: [source("web", digest(url), url, text)],
    }
  })
}

const animeTypes = new Set(["TV", "ONA", "OVA", "TV Special"])
export async function searchProvider(
  provider: Provider,
  query: string,
  signal?: AbortSignal,
  language = "en",
): Promise<Row[]> {
  if (provider === "tvmaze") {
    const rows = await providerRequest(provider, "/search/shows", signal, { q: query })
    return rows.map((x: Row) => x.show).filter((s: Row) => s.type === "Animation")
  }
  if (provider === "tmdb") {
    const data = await providerRequest(provider, "/search/tv", signal, {
      query,
      include_adult: "true",
      language,
    })
    return data.results.filter((s: Row) => s.genre_ids?.includes(16))
  }
  const data = await providerRequest(provider, "/anime", signal, { q: query, limit: "10", sfw: "true" })
  return data.data.filter((s: Row) => animeTypes.has(s.type))
}

export async function discover(query: string, signal?: AbortSignal, language = "en") {
  const names: Provider[] = ["tvmaze"]
  if (process.env.TMDB_READ_TOKEN) names.unshift("tmdb")
  if (process.env.ENABLE_JIKAN === "true") names.push("jikan")
  const provider_errors: { provider: string; code: string }[] = []
  const batches = await Promise.all(
    names.map(async (provider) => {
      try {
        const rows = await searchProvider(provider, query, signal, language)
        return rows.slice(0, 5).map((row) => {
          const external_id = String(row.id ?? row.mal_id)
          const description = plain(row.overview || row.summary || row.synopsis).slice(0, 3000)
          const url = provider === "tmdb" ? "https://www.themoviedb.org/tv/" + external_id : row.url
          return {
            provider,
            external_id,
            title: row.name || row.title,
            description,
            date: row.first_air_date || row.premiered || row.aired?.from,
            sources: [source(provider, external_id, url, description)],
          }
        })
      } catch {
        signal?.throwIfAborted()
        provider_errors.push({ provider, code: "unavailable" })
        return []
      }
    }),
  )
  return { candidates: batches.flat(), provider_errors }
}

export async function getBundle(provider: Provider, id: string, signal?: AbortSignal) {
  if (!/^\d+$/.test(id)) fail(400, "Invalid show ID.")
  if (provider === "tvmaze") {
    const path = "/shows/" + id
    const show = await providerRequest(provider, path, signal)
    if (show.type !== "Animation") fail(422, "Expected an animated show.")
    const [cast, aliases, episodes] = await Promise.all(
      ["cast", "akas", "episodes"].map(async (part) =>
        providerRequest(provider, path + "/" + part, signal).catch(() => {
          signal?.throwIfAborted()
          return []
        }),
      ),
    )
    return { show, cast, aliases, episodes }
  }
  if (provider === "tmdb") {
    const show = await providerRequest(provider, "/tv/" + id, signal, {
      append_to_response: "translations,alternative_titles,external_ids,aggregate_credits",
    })
    if (!show.genres?.some((g: Row) => g.id === 16)) fail(422, "Expected an animated show.")
    return { show }
  }
  const show = (await providerRequest(provider, "/anime/" + id + "/full", signal)).data
  if (!animeTypes.has(show.type)) fail(422, "Expected an anime series.")
  const cast = (await providerRequest(provider, "/anime/" + id + "/characters", signal)).data
  return { show, cast }
}

export async function wikiAliases(imdb: string, signal?: AbortSignal) {
  if (!/^tt\d+$/.test(imdb)) return
  const data = await providerRequest(
    "wikidata",
    "",
    signal,
    {
      action: "query",
      list: "search",
      srsearch: "haswbstatement:P345=" + imdb,
      srnamespace: "0",
      format: "json",
    },
    86_400,
  )
  const ids = (data.query?.search ?? [])
    .map((row: Row) => row.title)
    .filter((id: string) => /^Q\d+$/.test(id))
    .slice(0, 3)
  if (!ids.length) return
  const entities = await providerRequest(
    "wikidata",
    "",
    signal,
    {
      action: "wbgetentities",
      ids: ids.join("|"),
      props: "labels|aliases|claims",
      languages: "en|fr|ar",
      format: "json",
    },
    86_400,
  )
  for (const e of Object.values<Row>(entities.entities ?? {})) {
    if (e.claims?.P345?.some((claim: Row) => claim.mainsnak?.datavalue?.value === imdb)) {
      const aliases: Record<string, string[]> = {}
      for (const lang of ["en", "fr", "ar"]) {
        aliases[lang] = [...(e.aliases?.[lang] ?? []), e.labels?.[lang]]
          .filter(Boolean)
          .map((item) => item.value)
      }
      return { id: e.id, aliases }
    }
  }
}
