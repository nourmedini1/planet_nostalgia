import { test, after } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { catalogRoutes, catalogTools, searchCatalog } from "../lib/catalog"
import {
  normalizeBundle,
  saveBundle,
  characters,
  availability,
  episodes,
  stableId,
  getShow,
} from "../lib/catalog/records"
import { approvedUrl, readEvidence, searchProvider, webSearch } from "../lib/catalog/providers"
import { normalize } from "../lib/catalog/search"
import { verifyMatches } from "../lib/catalog/identify"
import { db, closeDb } from "../lib/db"

assert.match(process.env.MONGO_DB || "", /^pn_test_/, "Run via npm test using an isolated database.")
after(closeDb)

const show = {
  id: 90921,
  type: "Animation",
  name: "Underwater Helpers",
  language: "English",
  premiered: "1999-04-03",
  summary: "<p>A yellow sponge works at a restaurant.</p>",
  url: "https://www.tvmaze.com/shows/90921",
  externals: { imdb: "tt0980000" },
  genres: ["Comedy"],
  network: { country: { code: "US" }, name: "Test Network" },
}
const fixture = {
  show,
  aliases: [{ name: "Bob l’éponge" }, { name: "سبونج بوب" }],
  cast: [
    {
      character: { id: 1111, name: "SpongePants", image: null },
      person: { name: "Actor", id: 3, image: { original: "https://static.tvmaze.com/actor.jpg" } },
    },
  ],
  episodes: [
    {
      id: 88771,
      name: "Appetizer",
      season: 1,
      number: 2,
      summary: "An underwater burger contest.",
      url: "https://www.tvmaze.com/episodes/88771",
    },
  ],
}

test("preserves identifiers, actual character photos, aliases and credit boundaries", () => {
  const data = normalizeBundle("tvmaze", fixture)
  assert.equal(data.show.id, stableId("tvmaze:90921"))
  assert.deepEqual(data.characters[0].images, [])
  assert.match(data.characters[0].voice_actors[0].image, /actor.jpg$/)
  assert.equal(data.show.descriptions.en, "A yellow sponge works at a restaurant.")
  assert.equal(normalize("éponge"), "eponge")
  assert.equal(normalize("أَهْلاً"), normalize("اهلا"))
  assert.equal(data.episodes[0].description, "An underwater burger contest.")
  assert.equal(Object.keys(catalogTools).length, 12)
  assert.equal(catalogTools.where_to_watch.schema.safeParse({ show_id: data.show.id }).success, false)
})

test("only fetches HTTPS evidence on approved hosts and refuses redirected credentials", async () => {
  for (const url of [
    "http://127.0.0.1/",
    "https://www.tvmaze.com@localhost",
    "https://www.tvmaze.com:27017/",
    "https://www.tvmaze.com.example.org",
  ]) {
    assert.equal(approvedUrl(url), false)
    await assert.rejects(readEvidence(url), /cannot be opened/)
  }
  assert.equal(approvedUrl("https://www.tvmaze.com/shows/22"), true)
  assert.equal(approvedUrl("https://static.tvmaze.com/char.jpg", true), true)
})

test("only distinctive cited episode text can confirm a remembered scene", () => {
  const story = "A robot saves a kitten in a flooded library."
  const candidates = new Map([
    [
      "tvmaze:123",
      {
        evidence: [
          { id: "ep:2", kind: "episode", text: story },
          { id: "intro", kind: "synopsis", text: story },
        ],
      },
    ],
  ])
  const plan = {
    scene_clues: [story],
    retrieval_terms: ["kitten", "library"],
    title_queries: [],
    season_numbers: [],
    web_query: "",
    precision_query: "",
    needs_more_clues: false,
    follow_up: "",
  }
  const check = (patch: Record<string, unknown> = {}) =>
    verifyMatches(
      {
        matches: [
          {
            candidate_id: "tvmaze:123",
            fit: "strong",
            evidence_id: "ep:2",
            evidence_quote: story,
            scene_support: "supported",
            central_clue_support: "distinctive",
            supporting_clues: [story],
            conflicting_clues: [],
            ...patch,
          },
        ],
        follow_up: "",
      },
      candidates,
      plan,
    ).matches
  assert.equal(check()[0].fit, "strong")
  assert.equal(check({ evidence_id: "intro" })[0].fit, "possible")
  assert.equal(check({ conflicting_clues: ["Wrong animal"] })[0].fit, "possible")
  assert.equal(check({ scene_support: "partial" })[0].fit, "possible")
  assert.equal(check({ evidence_quote: "A robot saves a dog." }).length, 0)
  assert.equal(check({ central_clue_support: "generic" }).length, 0)
  assert.equal(check({ candidate_id: "invented:999" }).length, 0)
})

const isolated = !!process.env.MONGO_DB?.match(/test|fixture|temporary/i)
test(
  "repeatable import, matching IDs, remakes, translated and fuzzy queries, filters, cancellation",
  { skip: !isolated },
  async () => {
    const store = await db()
    const first = await saveBundle(normalizeBundle("tvmaze", fixture))
    assert.equal((await saveBundle(normalizeBundle("tvmaze", fixture))).id, first.id)
    const cast = await characters(first.id)
    assert.equal(cast.length, 1)
    assert.equal(cast[0].sources.length, 1)
    assert.equal((await episodes(first.id, 1)).length, 1)
    const tmdb = normalizeBundle("tmdb", {
      show: {
        id: 122550,
        name: show.name,
        first_air_date: show.premiered,
        genres: [{ name: "Comedy" }],
        origin_country: ["CA"],
        external_ids: { imdb_id: "tt0980000" },
      },
    })
    assert.equal((await saveBundle(tmdb)).id, first.id)
    assert.equal((await getShow(first.id)).external_ids.tmdb, "122550")
    const remake = normalizeBundle("tvmaze", {
      show: { ...show, id: 90922, premiered: "2024-01-02", externals: {} },
    })
    assert.notEqual((await saveBundle(remake)).id, first.id)
    const matches = await searchCatalog(show.name)
    assert.equal(matches.results.filter((x) => x.show.title === show.name).length, 2)
    assert.equal(matches.needs_clarification, true)
    for (const title of ["Bob l'eponge", "سبونج بوب", "SponjePants"]) {
      const result = await searchCatalog(title, { country: "ca", year_to: 2000, broadcast_country: "us" })
      assert.equal(result.results[0]?.show.id, first.id)
    }
    assert.equal(
      (await searchCatalog(show.name, { year_from: 2020 })).results.some((r) => r.show.id === first.id),
      false,
    )
    // A few shared letter pairs should not turn into a match when filters exclude the title.
    const unrelated = await searchCatalog("SpongeBob", { network: "Test Network", year_from: 2020 })
    assert.equal(unrelated.total, 0)
    const path = ["shows"]
    const res = await catalogRoutes(
      new Request("http://localhost/api/v1/shows?q=Underwater%20Helpers&limit=1"),
      path,
    )
    assert.equal((await res!.json()).results.length, 1)
    assert.ok(await store.collection("search_events").findOne({ show_ids: first.id }))
    const stopped = normalizeBundle("tvmaze", { show: { ...show, id: 90923, externals: {} } })
    await assert.rejects(
      saveBundle(stopped, {
        signal: new AbortController().signal,
        language: "en",
        conversationId: "c",
        userId: "u",
        runId: "r",
        check: async () => {
          throw Error("stopped")
        },
      }),
      /stopped/,
    )
    assert.equal(await store.collection("shows").countDocuments({ id: stopped.show.id }), 0)
  },
)

test(
  "providers retry 429 once, cache, omit live action and report missing regional availability",
  { skip: !isolated },
  async (t) => {
    const fixtureId = randomUUID()
    let attempts = 0
    const prev = [process.env.TMDB_READ_TOKEN, process.env.SERPER_API_KEY]
    process.env.TMDB_READ_TOKEN = "fixture"
    process.env.SERPER_API_KEY = "fixture"
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      assert.equal(init.redirect, "manual")
      if (url.includes("/watch/providers")) return Response.json({ results: {} })
      if (url.includes("google.serper.dev"))
        return Response.json({
          organic: [{ link: "https://example.org/", title: "Fixture", snippet: "Clues" }],
        })
      attempts++
      if (attempts === 1) return new Response(null, { status: 429, headers: { "Retry-After": "0" } })
      return Response.json([{ show }, { show: { type: "Scripted" } }])
    })
    try {
      for (let i = 0; i < 2; i++) assert.equal((await searchProvider("tvmaze", fixtureId)).length, 1)
      assert.equal(attempts, 2)
      assert.equal((await webSearch(fixtureId))[0].sources[0].provider, "serper")
      const item = await availability(stableId("tvmaze:90921"), "TN")
      assert.equal(item.offers.length, 0)
      assert.match(item.message, /unknown/)
      assert.match(item.attribution, /JustWatch/)
      const controller = new AbortController()
      controller.abort()
      await assert.rejects(searchProvider("tvmaze", fixtureId, controller.signal), { name: "AbortError" })
    } finally {
      for (const [i, key] of ["TMDB_READ_TOKEN", "SERPER_API_KEY"].entries()) {
        if (prev[i]) process.env[key] = prev[i]
        else delete process.env[key]
      }
    }
  },
)

test(
  "non-episode clues search external titles, verify cast and import only the evidenced series",
  { skip: !isolated },
  async (t) => {
    const controller = new AbortController()
    const ctx = {
      signal: controller.signal,
      language: "en" as const,
      userId: "fixture",
      conversationId: "fixture",
      runId: "fixture",
      check: async () => controller.signal.throwIfAborted(),
    }
    const prev = process.env.ANTHROPIC_API_KEY
    process.env.ANTHROPIC_API_KEY = "fixture"
    const title = "Unseeded Clockwork Hero"
    const query = "A robot teenager named Pearl builds a rocket"
    const portrait = "https://static.tvmaze.com/character.jpg"
    const heard: string[] = []
    let sawCast = false
    t.mock.method(globalThis, "fetch", async (url: string | Request, init: RequestInit) => {
      const endpoint = new URL(typeof url === "string" ? url : url.url)
      heard.push(endpoint.pathname)
      if (endpoint.hostname === "api.anthropic.com") {
        const request = JSON.parse(String(init.body))
        const turn = JSON.parse(request.messages[0].content[0].text)
        if (turn.candidates)
          sawCast = turn.candidates.some((row: any) =>
            row.evidence.some((e: any) => e.kind === "cast" && e.text.includes("Pearl")),
          )
        const result = !turn.candidates
          ? {
              title_queries: [title],
              web_query: query,
              precision_query: query,
              scene_clues: [],
              retrieval_terms: [],
              season_numbers: [],
              needs_more_clues: false,
              follow_up: "",
            }
          : {
              matches: [
                {
                  candidate_id: "tvmaze:98765",
                  evidence_id: "tvmaze:98765:synopsis",
                  evidence_quote: query,
                  fit: "strong",
                  central_clue_support: "distinctive",
                  scene_support: "not_applicable",
                  supporting_clues: ["robot"],
                  conflicting_clues: [],
                },
              ],
              follow_up: "",
            }
        return Response.json({ type: "message", content: [{ type: "text", text: JSON.stringify(result) }] })
      }
      assert.equal(endpoint.hostname, "api.tvmaze.com")
      const row = {
        ...show,
        id: 98765,
        externals: {},
        name: title,
        summary: query,
        url: "https://www.tvmaze.com/shows/98765",
        image: { original: "https://static.tvmaze.com/poster.jpg" },
      }
      if (endpoint.pathname === "/search/shows") return Response.json([{ show: row }])
      if (endpoint.pathname === "/shows/98765") return Response.json(row)
      if (endpoint.pathname === "/shows/98765/cast")
        return Response.json([{ character: { id: 2222, name: "Pearl", image: { original: portrait } } }])
      return Response.json([])
    })
    try {
      const data: any = await catalogTools.identify_show.run(
        { description: query, character_name: "Pearl" },
        ctx,
      )
      assert.equal(data.needs_clarification, false)
      assert.equal(data.results[0].show.title, title)
      assert.equal(data.results[0].show.external_ids.tvmaze, "98765")
      assert.equal(sawCast, true)
      assert.equal((await characters(data.results[0].show.id))[0].images[0].url, portrait)
      assert.ok(heard.includes("/search/shows"))
      assert.ok(heard.includes("/shows/98765"))
    } finally {
      if (prev) process.env.ANTHROPIC_API_KEY = prev
      else delete process.env.ANTHROPIC_API_KEY
    }
  },
)

test(
  "reindexing reuses cached vectors and keeps stable text and portrait IDs",
  { skip: !isolated },
  async (t) => {
    const { indexShow } = await import("../lib/vectors")
    const prev = process.env.OPENROUTER_API_KEY
    process.env.OPENROUTER_API_KEY = "fixture"
    const title = randomUUID(),
      id = randomUUID(),
      character = randomUUID()
    const data = { title, id, descriptions: { en: "", ja: "確認", ar: "مرحبا" } }
    const cast = [
      { id: character, images: [{ kind: "character", url: "https://static.tvmaze.com/" + id + ".jpg" }] },
    ]
    const inputs: any[] = [],
      upserts: string[][] = [],
      filters: any[] = []
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      const request = init.body ? JSON.parse(String(init.body)) : {}
      if (url.includes("openrouter.ai")) {
        inputs.push(request.input[0])
        return Response.json({ data: [{ index: 0, embedding: Array(request.dimensions).fill(0.01) }] })
      }
      if (url.includes("/points?")) upserts.push(request.points.map((p: any) => p.id))
      if (url.includes("/points/delete")) filters.push(request.filter)
      return Response.json({ result: {} })
    })
    try {
      await indexShow(data, cast, undefined, true)
      await indexShow(data, cast, undefined, true)
      await indexShow(data, cast, undefined, false)
      assert.equal(inputs.length, 3)
      assert.equal(inputs[2].content[0].image_url.url, cast[0].images[0].url)
      assert.deepEqual(upserts[0], upserts[1])
      assert.ok(upserts[0].includes(stableId("portrait:" + character)))
      assert.deepEqual(filters[0].must_not[0].has_id, upserts[0])
      assert.equal(filters[2].must[1].match.value, "text")
    } finally {
      if (prev) process.env.OPENROUTER_API_KEY = prev
      else delete process.env.OPENROUTER_API_KEY
    }
  },
)
