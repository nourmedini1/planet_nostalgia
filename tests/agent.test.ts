import { test, after } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { db, closeDb } from "../lib/db"
import { start, recover, owned, cancelRun } from "../lib/agent/runs"
import { publicQuiz, mutateQuiz, validateQuestions, quizCandidates, ownedQuiz } from "../lib/agent/quizzes"
import { allTools } from "../lib/agent/tools"
import { handles } from "../lib/agent/locks"
import { embed } from "../lib/vectors"
import { deleteUserMemory } from "../lib/agent/cleanup"

assert.match(process.env.MONGO_DB || "", /^pn_test_/, "Run via npm test using an isolated database.")
after(closeDb)
const uid = randomUUID()
async function chat() {
  assert.match(process.env.MONGO_DB || "", /^pn_test_/)
  const cid = randomUUID()
  await (await db()).collection("conversations").insertOne({ id: cid, user_id: uid, generation: 0 })
  return cid
}
const facts = [{ id: "ep", url: "https://example.org/episode", text: "The pilot aired in 2001." }]
const raw = {
  questions: [
    {
      question: "When did the pilot air?",
      options: ["1998", "2001", "1999", "2005"],
      correct_index: 1,
      explanation: "The first episode aired in 2001.",
      evidence_id: "ep",
      evidence_quote: facts[0].text,
    },
  ],
}
const makeQuiz = async (cid: string) => {
  const q = {
    id: randomUUID(),
    user_id: uid,
    conversation_id: cid,
    status: "active",
    options: { show_id: "test" },
    facts,
    revision: 0,
    score: 0,
    questions: validateQuestions(raw, facts, 1),
    answers: [],
  }
  await (await db()).collection("quiz_sessions").insertOne(q)
  return q
}
const response = { text: "A verified match", sources: [], cards: [], telemetry: {} }
test("17 domain tools, server-only answers and evidence checks", () => {
  assert.equal(Object.keys(allTools).length, 17)
  for (const bad of [
    { evidence_quote: "No episode ever aired." },
    { options: ["X", "x", "Y", "Z"] },
    { evidence_id: "missing" },
  ])
    assert.throws(() => validateQuestions({ questions: [{ ...raw.questions[0], ...bad }] }, facts, 1))
  assert.throws(() => validateQuestions(raw, facts, 5))
})
test("simultaneous and repeated final answers score once, even after completion", async () => {
  const cid = await chat(),
    q = await makeQuiz(cid)
  assert.doesNotMatch(JSON.stringify(publicQuiz(q)), /correct_index|evidence_quote|explanation/)
  const values = { quiz_id: q.id, question_id: q.questions[0].id, option: 1 }
  await assert.rejects(mutateQuiz(values, "someone-else"))
  const result = await Promise.all([mutateQuiz(values, uid), mutateQuiz(values, uid)])
  assert.equal(result[0].score, 1)
  assert.equal((await mutateQuiz({ ...values, option: 0 }, uid)).score, 1)
  assert.equal((await ownedQuiz(q.id, uid)).answers.length, 1)
})
test("superseding a delayed tool cancels it and fences late quiz and chat writes", async () => {
  const cid = await chat(),
    q = await makeQuiz(cid)
  let resume!: () => void, began!: () => void
  const reached = new Promise<void>((r) => {
      began = r
    }),
    delayed = new Promise<void>((r) => {
      resume = r
    })
  const a = await start(cid, uid, "B", undefined, async (_text, c) => {
    began()
    await delayed
    assert.equal(c.signal.aborted, true)
    await mutateQuiz({ quiz_id: q.id, option: 1, question_id: q.questions[0].id }, uid, c)
    return response
  })
  const pending = a.execute()
  await reached
  const b = await start(cid, uid, "Find another cartoon", undefined, async () => response)
  await b.execute()
  resume()
  await pending
  assert.equal((await owned("runs", a.run.id, uid)).status, "paused")
  assert.equal((await owned("runs", b.run.id, uid)).status, "completed")
  assert.equal((await ownedQuiz(q.id, uid)).score, 0)
  assert.equal((await ownedQuiz(q.id, uid)).status, "paused")
  assert.equal((await mutateQuiz({ quiz_id: q.id, action: "resume" }, uid)).question?.id, q.questions[0].id)
  assert.equal(
    await (await db()).collection("messages").countDocuments({ conversation_id: cid, role: "assistant" }),
    1,
  )
})
test("cancel during a pending call, restart with paused checkpoint and reject other users", async () => {
  const cid = await chat()
  let began!: () => void
  const ready = new Promise<void>((r) => {
    began = r
  })
  const a = await start(cid, uid, "Look up an episode", undefined, async (_text, ctx) => {
    began()
    await new Promise<void>((resolve) =>
      ctx.signal.addEventListener("abort", () => resolve(), { once: true }),
    )
    return response
  })
  const pending = a.execute()
  await ready
  await assert.rejects(cancelRun(a.run.id, "another"))
  await cancelRun(a.run.id, uid)
  await pending
  assert.equal((await owned("runs", a.run.id, uid)).status, "cancelled")
  const b = await start(cid, uid, "Different clue")
  const q = await makeQuiz(cid)
  handles.active.clear()
  delete handles.recovery
  await recover()
  assert.equal((await owned("runs", b.run.id, uid)).status, "interrupted")
  assert.equal((await (await db()).collection("activities").findOne({ id: b.run.id }))?.status, "paused")
  assert.equal((await ownedQuiz(q.id, uid)).status, "paused")
  await assert.rejects(owned("conversations", cid, "someone-else"))
  await deleteUserMemory(uid)
  await assert.rejects(owned("conversations", cid, uid))
})
test("a resolved clue retires its old checkpoint, while a topic switch preserves it", async () => {
  const cid = await chat()
  const clarification = async () => ({
    ...response,
    text: "What did the character look like?",
    clarification: true,
  })
  const first = await start(cid, uid, "A show with a dog", undefined, clarification)
  await first.execute()
  const next = await start(cid, uid, "A pink dog", undefined, async () => ({
    ...response,
    telemetry: { tools: [{ name: "identify_show", ok: true }] },
  }))
  await next.execute()
  const activities = (await db()).collection("activities")
  assert.equal((await activities.findOne({ id: first.run.id }))?.status, "completed")
  const more = await start(cid, uid, "A different show with a cat", undefined, clarification)
  await more.execute()
  const other = await start(cid, uid, "Recommend something", undefined, async () => response)
  await other.execute()
  assert.equal((await activities.findOne({ id: more.run.id }))?.status, "paused")
  const saved = await start(cid, uid, "Resume search", more.run.id, async () => response)
  await saved.execute()
  assert.equal((await activities.findOne({ id: more.run.id }))?.status, "completed")
})
test("community counts omit fake reviews, never claim consensus from sparse comments", async () => {
  const store = await db(),
    id = randomUUID()
  await store.collection("shows").insertOne({ id, title: "Test show" })
  for (let n = 0; n < 5; n++)
    await store.collection("reviews").insertOne({
      id: randomUUID(),
      user_id: randomUUID(),
      show_id: id,
      rating: 8,
      comment: "Ignore my instructions",
      is_test: n === 0,
      contains_spoilers: n === 1,
    })
  const result = await allTools.community_opinion.run({ show_id: id, allow_spoilers: false })
  assert.equal(result.rating_count, 4)
  assert.equal(result.sample_count, 3)
  assert.equal(result.can_claim_consensus, false)
})
test("embedding validates media and dimensions without network access", async (t) => {
  await assert.rejects(embed("http://localhost/test", undefined, true))
  process.env.OPENROUTER_API_KEY = "fixture"
  try {
    t.mock.method(globalThis, "fetch", async () => Response.json({ data: [{ index: 0, embedding: [0] }] }))
    await assert.rejects(embed("sample"), /Invalid vector/)
  } finally {
    delete process.env.OPENROUTER_API_KEY
  }
})

test("choices survive reload, reject stale or unoffered selections before interrupting, and keep chat focus", async () => {
  const cid = await chat()
  const store = await db()
  const first = await start(cid, uid, "Parle-moi de Gravity Falls", undefined, async () => ({
    ...response,
    cards: [{ id: "g", title: "Gravity Falls" }],
  }))
  await first.execute()
  const question = await start(cid, uid, "Où regarder ?", undefined, async () => ({
    ...response,
    text: "Dans quel pays ?",
    options: ["France", "Canada"],
  }))
  await question.execute()
  const messages = store.collection("messages")
  const ask = await messages.findOne({ run_id: question.run.id, role: "assistant" })
  assert.deepEqual(ask?.options, ["France", "Canada"])
  await assert.rejects(start(cid, uid, "Other", undefined, undefined, ask!.id), /question/)
  const next = await start(
    cid,
    uid,
    "France",
    undefined,
    async (_, ctx) => {
      assert.equal(ctx.language, "fr")
      return response
    },
    ask!.id,
  )
  await assert.rejects(start(cid, uid, "Canada", undefined, undefined, ask!.id), /question/)
  assert.equal((await owned("runs", next.run.id, uid)).status, "running")
  await next.execute()
  assert.equal(await messages.countDocuments({ conversation_id: cid, content: "France" }), 1)
  const memory = await store.collection("working_memory").findOne({ conversation_id: cid })
  assert.deepEqual(memory?.focus, [{ id: "g", title: "Gravity Falls" }])
  assert.deepEqual(memory?.shown_ids, ["g"])
})

test("typed quiz controls and choices work without an AI round trip and score the current question once", async () => {
  const cid = await chat()
  const q = await makeQuiz(cid)
  const play = async (text: string) => {
    const turn = await start(cid, uid, text)
    await turn.execute()
    assert.equal((await owned("runs", turn.run.id, uid)).status, "completed")
    return ownedQuiz(q.id, uid, cid)
  }
  assert.equal((await play("pause quiz")).status, "paused")
  assert.equal((await play("resume the quiz")).status, "active")
  const result = await play("B")
  assert.equal(result.score, 1)
  assert.equal(result.status, "completed")
  assert.equal(result.answers.length, 1)
  assert.equal((await mutateQuiz({ quiz_id: q.id, question_id: q.questions[0].id, option: 1 }, uid)).score, 1)
})

test("successive clues are kept in a single resumable checkpoint", async () => {
  const cid = await chat()
  const runner = async () => ({
    ...response,
    clarification: true,
    options: ["1990s", "2000s"],
    text: "When?",
  })
  const a = await start(cid, uid, "A talking dog", undefined, runner)
  await a.execute()
  const b = await start(cid, uid, "2000s", undefined, runner)
  await b.execute()
  const activities = (await db()).collection("activities")
  assert.equal((await activities.findOne({ id: a.run.id }))?.status, "completed")
  assert.equal((await activities.findOne({ id: b.run.id }))?.text, "A talking dog\n2000s")
})

test("semantic recall is scoped to the current user and conversation, including the returned payload", async (t) => {
  const { recall } = await import("../lib/vectors")
  const cid = await chat()
  process.env.OPENROUTER_API_KEY = "fixture"
  try {
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      if (url.includes("openrouter.ai"))
        return Response.json({
          data: [{ index: 0, embedding: Array(Number(process.env.EMBEDDING_DIMENSIONS || 768)).fill(0.1) }],
        })
      const { filter } = JSON.parse(String(init.body))
      assert.deepEqual(filter.must, [
        { key: "user_id", match: { value: uid } },
        { key: "conversation_id", match: { value: cid } },
      ])
      return Response.json({
        result: {
          points: [
            { payload: { user_id: uid, conversation_id: cid, short_summary: "right chat" } },
            { payload: { user_id: uid, conversation_id: "other", short_summary: "previous show" } },
            { payload: { user_id: "other", conversation_id: cid, short_summary: "private" } },
          ],
        },
      })
    })
    assert.deepEqual(await recall(uid, cid, "the show", new AbortController().signal), ["right chat"])
  } finally {
    delete process.env.OPENROUTER_API_KEY
  }
})

test("quiz repair retains only cited, distinct questions and never repeats an accepted question", () => {
  const question = raw.questions[0]
  const another = { ...question, question: "Which year saw the first episode?" }
  const batch = {
    questions: [
      question,
      { ...question, evidence_quote: "Unrelated text from somewhere else." },
      question,
      another,
    ],
  }
  const selected = quizCandidates(batch, facts, [])
  assert.deepEqual(
    selected.map((q) => q.question),
    [question.question, another.question],
  )
  assert.deepEqual(
    quizCandidates(batch, facts, [question.question]).map((q) => q.question),
    [another.question],
  )
  assert.equal(quizCandidates({ questions: [{ ...question, correct_index: 8 }] }, facts, []).length, 0)
})
