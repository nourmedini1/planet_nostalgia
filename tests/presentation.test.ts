import { test } from "node:test"
import assert from "node:assert/strict"
import {
  present,
  quickReplies,
  type Answer,
  type Evidence,
  type TurnContext,
} from "../lib/agent/presentation"
import { toolPayload } from "../lib/agent/guide"
import { relatedShows } from "../lib/catalog/search"

const poster = { kind: "poster", url: "https://image.tmdb.org/poster.jpg" }
const source = { url: "https://www.tvmaze.com/shows/123", provider: "tvmaze" }
const robot = { id: "r", title: "My Life as a Teenage Robot", images: [poster], sources: [source] }
const falls = { id: "g", title: "Gravity Falls", genres: ["Mystery", "Adventure"] }
const detective = { id: "d", title: "Detective Conan", genres: ["Mystery"] }
const other = { id: "o", title: "Another cartoon", genres: ["Comedy"] }
const request: TurnContext = { language: "en", request: "What was her name?", shown: ["r"], focus: [robot] }
const details: Evidence = { ref: "t1", name: "show_details", args: { show_id: "r" }, data: robot }
const answer: Answer = {
  kind: "fact",
  text: "Jenny, also called XJ-9.",
  show_ids: ["r"],
  evidence: ["t1"],
  options: [],
}
function render(patch: Partial<Answer>, calls: Evidence[], context: Partial<TurnContext> = {}) {
  const view = present({ ...answer, ...patch }, calls, { ...request, ...context })
  if (typeof view === "string") assert.fail(view)
  return view
}

test("a verified scene adds one show and its citation, never intermediate candidates", () => {
  const episode = { url: "https://www.tvmaze.com/episodes/42", provider: "tvmaze" }
  const evidence = {
    sources: [episode, source, { url: "http://unsafe.invalid" }, { url: "https://x:y@unsafe.invalid/" }],
  }
  const match = { show: falls, fit: "strong", evidence }
  const calls: Evidence[] = [
    details,
    {
      name: "identify_show",
      ref: "t2",
      args: {},
      data: { results: [match, { show: other, fit: "possible" }] },
    },
  ]
  const reply = render(
    { kind: "identify", text: falls.title, show_ids: ["g"], evidence: ["t1", "t2"] },
    calls,
  )
  assert.deepEqual(
    reply.cards.map((c) => c.id),
    ["g"],
  )
  assert.deepEqual(reply.focus, [{ id: "g", title: "Gravity Falls" }])
  assert.deepEqual(
    reply.sources.map((s) => s.url),
    [episode.url, source.url],
  )
})

test("facts, reviews, thanks and a repeated overview do not reattach the robot", () => {
  const character: Evidence = {
    ref: "t1",
    name: "show_characters",
    args: { show_id: "r" },
    data: { show: robot, characters: [{ name: "Jenny", show_id: "r" }] },
  }
  const opinion: Evidence = { ...details, name: "community_opinion", data: { rating_count: 0, show_id: "r" } }
  for (const reply of [
    render({}, [character]),
    render({ kind: "overview", text: robot.title }, [details]),
    render({ kind: "community" }, [opinion]),
    render({ kind: "chat", evidence: [], show_ids: [], text: "Welcome!" }, []),
  ]) {
    assert.deepEqual(reply.cards, [])
    assert.deepEqual(reply.sources, [])
  }
  assert.match(render({ kind: "community" }, [opinion]).text, /Nobody/)
  assert.deepEqual(render({}, [character]).focus, [{ id: "r", title: robot.title }])
  assert.equal(render({ kind: "poster" }, [details]).cards.length, 0)
  assert.deepEqual(
    render({ kind: "poster" }, [details], { request: "Show me the poster again." }).cards[0].images,
    [poster],
  )
})

test("character picture requests use actual portraits, never voice actors or a redundant poster", () => {
  const image = { kind: "character", url: "https://static.tvmaze.com/jenny.png" }
  const characters = [
    { show_id: "r", name: "Jenny", images: [{ ...image, kind: "actor" }, image] },
    { show_id: "r", name: "No image", voice_actors: [{ image: "https://example.org/actor.jpg" }] },
    { show_id: "other", name: "Unrelated", images: [image] },
  ]
  const cast: Evidence = { ...details, name: "show_characters", data: { show: robot, characters } }
  const reply = render({ kind: "portraits" }, [cast], { request: "Montre-moi une photo de Jenny." })
  assert.equal(reply.cards[0].portraits_only, true)
  assert.deepEqual(reply.cards[0].characters, [{ name: "Jenny", images: [image] }])
  assert.doesNotMatch(JSON.stringify(reply.cards), /actor|poster|Unrelated/)
})

test("ambiguous or conflicting evidence forces a question and hides candidate IDs from the model", () => {
  const match = { show: robot, fit: "strong", evidence: { sources: [source] } }
  for (const results of [
    [],
    [match, { ...match, show: falls }],
    [{ ...match, conflicting_clues: ["wrong decade"] }],
  ]) {
    const call: Evidence = {
      ...details,
      name: "identify_show",
      data: { results, follow_up: "What era? What color?" },
    }
    assert.doesNotMatch(JSON.stringify(toolPayload(call)), /Teenage Robot|Gravity Falls/)
    const reply = render({ kind: "identify", text: robot.title }, [call])
    assert.equal(reply.text, "What era?")
    assert.equal(reply.clarification, true)
    assert.deepEqual(reply.focus, [])
    assert.deepEqual(reply.cards, [])
    assert.deepEqual(reply.sources, [])
  }
})

test("recommendation order follows selected titles, excludes the seed and keeps ordinal references", () => {
  const recs: Evidence = {
    name: "recommend_shows",
    ref: "t2",
    args: { show_id: "r" },
    data: { results: [falls, other, detective].map((show) => ({ show })) },
  }
  const draft: Answer = {
    ...answer,
    kind: "recommendations",
    text: "Detective Conan and Gravity Falls",
    evidence: ["t1", "t2"],
    show_ids: ["d", "g", "g"],
  }
  const reply = render(draft, [details, recs])
  assert.deepEqual(
    reply.cards.map((s) => s.id),
    ["d", "g"],
  )
  assert.deepEqual(
    reply.focus?.map((s) => s.id),
    ["d", "g"],
  )
  assert.equal(typeof present({ ...draft, show_ids: ["r"] }, [details, recs], request), "string")
  assert.equal(
    relatedShows(falls, [falls, other, detective], ["mysteries"], new Map([["o", 0.6]]))[0].show.id,
    "d",
  )
})

test("unknown evidence, mismatched IDs, unsupported content and raw links cannot pass verification", () => {
  for (const patch of [
    { show_ids: ["g"] },
    { evidence: ["t2"] },
    { text: "In my database" },
    { text: "[link](https://example.org)" },
    { kind: "community" as const },
    { kind: "availability" as const },
  ]) {
    assert.equal(typeof present({ ...answer, ...patch }, [details], request), "string")
  }
})

test("availability is built from the regional response and retains JustWatch credit", () => {
  const data = {
    show_id: "r",
    country: "FR",
    checked_at: "2027-01-02T00:00:00Z",
    offers: [{ type: "flatrate", provider: "Verified" }],
    watch_link: "https://www.themoviedb.org/tv/1/watch?locale=FR",
  }
  const call: Evidence = { ...details, name: "where_to_watch", data }
  const reply = render({ kind: "availability", text: "Made-up service" }, [call], { language: "fr" })
  assert.match(reply.text, /France.*2027-01-02/)
  assert.match(reply.text, /Abonnement · Verified/)
  assert.match(reply.text, /JustWatch via TMDB/)
  assert.doesNotMatch(reply.text, /Made-up/)
  assert.ok(reply.text.includes(data.watch_link))
  assert.deepEqual(reply.cards, [])
  const none = render({ kind: "availability" }, [
    { ...call, data: { ...data, offers: [], watch_link: null } },
  ])
  assert.match(none.text, /couldn’t confirm/)
})

test("choices stay on questions, support three languages and reject markup, duplicates and guesses", () => {
  const options = [
    "A. Animal",
    "animal",
    "Robot",
    "Enfant",
    "https://example.org",
    "<img>",
    "La nuit",
    "Ne sais pas",
    "extra",
  ]
  assert.deepEqual(quickReplies(options), ["Animal", "Robot", "Enfant", "La nuit", "Ne sais pas"])
  assert.equal(quickReplies(["A", "A"]), undefined)
  const arabic = render({ kind: "clue", text: "أين كان يعيش؟", options: ["المدينة", "الغابة"] }, [], {
    language: "ar",
  })
  assert.deepEqual(arabic.options, ["المدينة", "الغابة"])
  const ask = render({ kind: "country", text: "Où ?" }, [], { language: "fr" })
  assert.ok(ask.options?.includes("France"))
  assert.equal(render({ options }, [details]).options, undefined)
  const uncertain: Evidence = {
    ...details,
    name: "identify_show",
    data: { results: [{ show: robot, fit: "possible" }], follow_up: "Which decade?" },
  }
  assert.deepEqual(render({ kind: "clue", options: ["1980s", "1990s", robot.title] }, [uncertain]).options, [
    "1980s",
    "1990s",
  ])
})

test("large tool outputs remain valid JSON and do not send pictures or quiz answer keys", () => {
  const data = {
    episodes: Array.from({ length: 500 }, (_, i) => ({
      number: i,
      description: "x".repeat(3000),
      correct_index: 1,
      images: [poster],
    })),
  }
  const result = toolPayload({ ...details, name: "show_episodes", data })
  const payload = JSON.stringify(result)
  assert.ok(payload.length <= 44000)
  assert.ok(JSON.parse(payload).episodes.length > 0)
  assert.doesNotMatch(payload, /correct_index|poster.jpg/)
})

test("missing artwork gives an honest alternative without attaching a different image", () => {
  const cast: Evidence = {
    ...details,
    name: "show_characters",
    data: { show: robot, characters: [{ name: "Jenny", show_id: "r", images: [] }] },
  }
  const view = render({ kind: "portraits", text: "Here’s Jenny!" }, [cast], {
    request: "Show me a picture of Jenny.",
  })
  assert.deepEqual(view.cards, [])
  assert.match(view.text, /couldn’t find/)
  assert.deepEqual(view.options, ["Show the poster", "No thanks"])
  const missing = render({ kind: "poster" }, [{ ...details, data: { ...robot, images: [] } }], {
    request: "Show the poster",
  })
  assert.deepEqual(missing.cards, [])
  assert.match(missing.text, /couldn’t find/)
})

test("evidence must include the displayed title and a verified source beyond a search snippet", () => {
  assert.equal(
    typeof present({ ...answer, kind: "overview", text: falls.title }, [details], request),
    "string",
  )
  assert.equal(
    typeof present(
      { ...answer, show_ids: [] },
      [{ ...details, name: "research_web", data: { results: [{ snippet: "unverified" }] } }],
      request,
    ),
    "string",
  )
})
