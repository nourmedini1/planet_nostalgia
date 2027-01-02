import assert from "node:assert/strict"
import { setTimeout as delay } from "node:timers/promises"
const base = (process.env.TEST_URL || "http://localhost:3000") + "/api/v1"
async function session() {
  const res = await fetch(base + "/sessions", { method: "POST" })
  const cookie = res.headers.get("set-cookie")!.split(";")[0]
  async function api(path: string, data?: unknown, status = 200) {
    const r = await fetch(base + path, {
      method: data ? "POST" : "GET",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(data),
    })
    assert.equal(r.status, status, path + " " + r.status)
    if (path.includes("events")) return r.text()
    return r.json()
  }
  const conv = "/conversations/" + (await api("/conversations", {})).id
  async function send(text: string, reply_to?: string) {
    return api(conv + "/messages", { text, reply_to }, 202)
  }
  async function turn(text: string, reply_to?: string) {
    const run = await send(text, reply_to)
    const events = await api("/runs/" + run.id + "/events")
    assert.match(events, /event: completed/)
    const replay = await api("/runs/" + run.id + "/events?after=1")
    assert.ok(!replay.includes("event: started"))
    const result = await api(conv)
    const answer = result.messages.at(-1)
    assert.equal(answer.run_id, run.id)
    assert.equal(answer.role, "assistant")
    assert.doesNotMatch(
      answer.content,
      /mcp__planet__|working_memory|show_id|tool calls?|local catalog|database|<reply>/i,
    )
    assert.doesNotMatch(
      events,
      /ANTHROPIC_API_KEY|OPENROUTER_API_KEY|correct_index|evidence_quote|mcp__planet__/,
    )
    console.log(
      text.slice(0, 28),
      answer?.content?.slice(0, 155),
      answer?.cards?.map((x: any) => x.title),
    )
    return result
  }
  return { conv, api, turn, send }
}
async function check() {
  const a = await session(),
    b = await session()
  await b.api(a.conv, undefined, 404)
  const slow = await a.send("Please find a cartoon where a teenage girl is a robot who saves the world.")
  await delay(2200)
  const stopped = await a.api("/runs/" + slow.id + "/cancel", {})
  assert.equal(stopped.status, "cancelled")
  console.log("Owner isolation and Stop passed")
  const quiz = (await a.turn("Give me a five-question spoiler-light quiz on SpongeBob SquarePants."))
    .quizzes[0]
  assert.equal(quiz?.total, 5)
  assert.equal(quiz.question.options.length, 4)
  assert.ok(!("correct_index" in quiz.question))
  const path = "/quizzes/" + quiz.id
  const data = { quiz_id: quiz.id, question_id: quiz.question.id, option: 0 }
  const q = await a.api(path + "/answers", data)
  const repeated = await a.api(path + "/answers", data)
  assert.equal(q.score, repeated.score)
  assert.equal(repeated.answered, 1)
  await a.api(path + "/actions", { quiz_id: quiz.id, action: "pause" })
  const search = await a.turn(
    "I remember a girl robot trying to be a normal teen and fit in at school. Which cartoon?",
  )
  assert.equal(search.quizzes[0].status, "paused")
  const found = search.messages.at(-1)
  assert.equal(found.cards.length, 1)
  assert.match(found.cards[0].title, /Teenage Robot/i)
  assert.ok(found.cards[0].images.some((im: any) => im.kind === "poster"))
  const name = (await a.turn("What was her name again?")).messages.at(-1)
  assert.match(name.content, /Jenny|XJ[ -]?9/i)
  assert.deepEqual(name.cards, [])
  const opinion = (await a.turn("What do people on Planet Nostalgia think of it?")).messages.at(-1)
  assert.deepEqual(opinion.cards, [])
  assert.deepEqual(opinion.sources, [])
  const resumed = await a.api(path + "/actions", { quiz_id: quiz.id, action: "resume" })
  assert.equal(q.question.id, resumed.question.id)
  assert.equal(q.score, resumed.score)
  assert.ok(!search.messages.some((m: any) => m.role === "assistant" && m.run_id === slow.id))
  console.log("Quiz, retry, switch and resume passed")
  const answer = await a.turn("B")
  assert.equal(answer.quizzes[0].answered, 2)
  assert.deepEqual(answer.messages.at(-1).cards, [])
  const country = (await a.turn("Where can I watch SpongeBob SquarePants?")).messages.at(-1)
  assert.ok(country.options?.length >= 2 && country.options.length <= 5)
  assert.deepEqual(country.cards, [])
  const selected = country.options.find((s: string) => s === "France") || country.options[0]
  const listing = (await a.turn(selected, country.id)).messages.at(-1)
  assert.match(listing.content, /JustWatch via TMDB/)
  assert.deepEqual(listing.cards, [])
  await a.api(a.conv + "/messages", { text: selected, reply_to: country.id }, 409)
  const recs = (await a.turn("Recommend two other cartoons similar to SpongeBob.")).messages.at(-1)
  assert.equal(recs.cards.length, 2)
  assert.ok(recs.cards.every((c: any) => !/SpongeBob SquarePants|Teenage Robot/i.test(c.title)))
  const vague = (
    await b.turn("I remember someone wearing blue. Ask me one question with choices to narrow it down.")
  ).messages.at(-1)
  assert.ok(vague.options?.length >= 2)
  assert.match(vague.content, /\?/)
  assert.deepEqual(vague.cards, [])
  console.log("Follow-ups, choice handling, stale replies and card selection passed")
}
check().catch((e) => {
  console.error(e.name, String(e.message).slice(0, 290))
  process.exitCode = 1
})
