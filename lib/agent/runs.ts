import { randomUUID } from "node:crypto"
import { db } from "../db"
import { fail, HttpError } from "../http"
import type { ToolContext } from "../context"
import { guide, type Reply } from "./guide"
import { locked, handles } from "./locks"
import { indexMemory } from "../vectors"

type Row = Record<string, any>
const now = () => new Date().toISOString()
export const publicFields = { projection: { _id: 0, telemetry: 0, user_id: 0 } }
export async function recover() {
  return (handles.recovery ??= (async () => {
    const store = await db()
    const runs = store.collection("runs")
    const interrupted = await runs.find({ status: { $in: ["running", "queued"] } }).toArray()
    for (const r of interrupted) await finish(r, "interrupted")
    for (const name of ["quiz_sessions", "activities"])
      await store.collection(name).updateMany({ status: "active" }, { $set: { status: "paused" } })
  })().catch((e) => {
    delete handles.recovery
    throw e
  }))
}
export async function owned(collection: "runs" | "conversations", id: string, user_id: string) {
  const row = await (
    await db()
  )
    .collection(collection)
    .findOne({ id, user_id }, { projection: { _id: 0, telemetry: 0 } })
  return row || fail(404, "Not found.")
}
async function event(run: Row, kind: string, data: Row) {
  const store = await db()
  const current = await store
    .collection("runs")
    .findOneAndUpdate(
      { id: run.id, status: "running" },
      { $inc: { event_seq: 1 } },
      { returnDocument: "after" },
    )
  if (!current) return
  await store
    .collection("run_events")
    .insertOne({ run_id: run.id, seq: current.event_seq, kind, data, at: now() })
}
async function finish(run: Row, status: string, extra: Row = {}) {
  const store = await db()
  if (run.status === "queued")
    await store.collection("runs").updateOne({ id: run.id }, { $set: { status: "running" } })
  await event(run, status, extra.error || {})
  await store
    .collection("runs")
    .updateOne({ id: run.id, status: "running" }, { $set: { status, ended_at: now(), ...extra } })
  if (handles.active.get(run.conversation_id)?.id === run.id) handles.active.delete(run.conversation_id)
}
async function pause(cid: string, cancel = false) {
  const store = await db()
  for (const name of ["activities", "quiz_sessions"])
    await store
      .collection(name)
      .updateMany(
        { conversation_id: cid, status: "active" },
        { $set: { status: cancel ? "cancelled" : "paused" }, $inc: { revision: 1 } },
      )
}
async function interrupt(cid: string, cancel: boolean) {
  const active = handles.active.get(cid)
  if (active) {
    active.controller.abort()
    await finish({ id: active.id, conversation_id: cid }, cancel ? "cancelled" : "paused")
  }
  await pause(cid, cancel)
}
export async function cancelRun(id: string, userId: string) {
  const run = await owned("runs", id, userId)
  return locked(run.conversation_id, async () => {
    if (handles.active.get(run.conversation_id)?.id === id) await interrupt(run.conversation_id, true)
    return owned("runs", id, userId)
  })
}

function language(text: string): ToolContext["language"] {
  if (/[\u0600-\u06ff]/.test(text)) return "ar"
  if (
    /[àâçéêîôù]|\b(je|dessin|avec|elle|dans|une|cherche|comment|quel|série|souviens|était|bonjour|pour|reprendre)\b/i.test(
      text,
    )
  )
    return "fr"
  return "en"
}
const stop = /^(?:stop|cancel|cancel (?:the|this) (?:quiz|search)|annule[r]?|arrête|توقف|ألغ|إلغاء)[.!\s]*$/iu
const continuing = /^(?:resume|continue|reprendre|reprends|استأنف|واصل)(?:\s|$)/i
const choice = /^(?:[a-d]|[1-4])[.)!\s]*$/i
type Runner = typeof guide

export async function start(
  cid: string,
  userId: string,
  text: string,
  resume?: string,
  runner: Runner = guide,
) {
  const store = await db()
  return locked(cid, async () => {
    await owned("conversations", cid, userId)
    const owner = { conversation_id: cid, user_id: userId }
    const cancelling = stop.test(text)
    const waiting = await store
      .collection("activities")
      .findOne({ ...owner, status: "active", waiting_for_clue: true })
    const quiz = await store.collection("quiz_sessions").findOne({ ...owner, status: "active" })
    if (resume) {
      const filter = { ...owner, id: resume, status: "paused" }
      if (
        !(await store.collection("activities").findOne(filter)) &&
        !(await store.collection("quiz_sessions").findOne(filter))
      )
        fail(404, "No saved activity found.")
    }
    // An answer to this question continues the current quiz. Other topics leave a checkpoint.
    const keep =
      quiz &&
      (choice.test(text) ||
        quiz.questions[quiz.answers.length]?.options?.some(
          (o: string) => o.toLowerCase() === text.toLowerCase(),
        ))
    if (!keep || handles.active.has(cid)) await interrupt(cid, cancelling)
    if (continuing.test(text) && !resume) {
      const recent = await store
        .collection("activities")
        .findOne({ ...owner, status: "paused" }, { sort: { updated_at: -1 } })
      if (!/quiz|مسابقة/i.test(text)) resume = recent?.id
    }
    if (resume)
      for (const name of ["activities", "quiz_sessions"])
        await store
          .collection(name)
          .updateOne(
            { ...owner, id: resume, status: "paused" },
            { $set: { status: "active" }, $inc: { revision: 1 } },
          )
    const chat = await store
      .collection("conversations")
      .findOneAndUpdate(
        { id: cid, user_id: userId },
        { $inc: { generation: 1 }, $set: { updated_at: now() } },
        { returnDocument: "after" },
      )
    if (!chat) fail(404, "Conversation not found.")
    const run = {
      ...owner,
      id: randomUUID(),
      generation: chat.generation,
      status: "running",
      event_seq: 0,
      created_at: now(),
    }
    await store.collection("runs").insertOne({ ...run })
    // A new turn may arrive before Next starts the background callback.
    if (!cancelling)
      await store.collection("activities").insertOne({
        ...owner,
        id: run.id,
        kind: "identify",
        text,
        status: "active",
        updated_at: now(),
      })
    await store.collection("messages").insertOne({
      id: randomUUID(),
      conversation_id: cid,
      role: "user",
      content: text,
      created_at: now(),
      run_id: run.id,
    })
    const controller = new AbortController()
    handles.active.set(cid, { id: run.id, controller })
    await event(run, "started", { generation: run.generation })
    const ctx: ToolContext = {
      userId,
      conversationId: cid,
      runId: run.id,
      signal: controller.signal,
      language: language(text),
      async check() {
        controller.signal.throwIfAborted()
        if (
          handles.active.get(cid)?.id !== run.id ||
          !(await store
            .collection("conversations")
            .findOne({ id: cid, user_id: userId, generation: run.generation }))
        )
          throw new Error("Interrupted")
        controller.signal.throwIfAborted()
      },
    }
    return { run, execute: () => execute(run, text, ctx, controller, resume, runner, waiting?.id) }
  })
}

async function execute(
  run: Row,
  text: string,
  ctx: ToolContext,
  controller: AbortController,
  resume: string | undefined,
  runner: Runner,
  waitingId?: string,
) {
  const store = await db(),
    cid = ctx.conversationId
  const start = Date.now()
  const timeout = setTimeout(() => controller.abort(), Number(process.env.RUN_TIMEOUT_SECONDS || 120) * 1000)
  const emit = (kind: string, data: Row) =>
    locked(cid, async () => {
      await ctx.check()
      await event(run, kind, data)
    })
  const owner = { conversation_id: cid, user_id: ctx.userId }
  try {
    await ctx.check()
    let reply: Reply
    if (stop.test(text))
      reply = {
        text: { en: "Stopped.", fr: "C’est arrêté.", ar: "تم الإيقاف." }[ctx.language],
        cards: [],
        sources: [],
        telemetry: {},
      }
    else {
      if (runner === guide && (!process.env.ANTHROPIC_API_KEY || process.env.AGENT_MODE === "catalog"))
        fail(503, "Chat is offline. You can still browse the library.")
      reply = await runner(text, ctx, controller, emit, resume)
    }
    await ctx.check()
    // Only publish verified answer text. Tool drafts and private reasoning stay off the wire.
    const record = {
      id: run.id,
      text: text + "\n" + reply.text.slice(0, 800),
      payload: { ...owner, short_summary: reply.text.slice(0, 500) },
      updated_at: now(),
    }
    const remember = process.env.OPENROUTER_API_KEY && !reply.clarification && !stop.test(text)
    await locked(cid, async () => {
      await ctx.check()
      await store
        .collection("activities")
        .updateOne(
          { id: run.id },
          {
            $set: {
              status: reply.clarification ? "active" : "completed",
              waiting_for_clue: !!reply.clarification,
              updated_at: now(),
            },
          },
        )
      // A follow-up replaces its previous checkpoint. A different topic leaves it paused.
      if (waitingId && !resume && reply.telemetry.tools?.some((t: Row) => t.name === "identify_show" && t.ok))
        await store
          .collection("activities")
          .updateOne({ ...owner, id: waitingId, status: "paused" }, { $set: { status: "completed" } })
      if (resume)
        await store
          .collection("activities")
          .updateOne({ ...owner, id: resume }, { $set: { status: "completed" } })
      const msg = {
        id: randomUUID(),
        role: "assistant",
        content: reply.text,
        cards: reply.cards,
        sources: reply.sources,
        conversation_id: cid,
        run_id: run.id,
        created_at: now(),
      }
      await store.collection("messages").insertOne(msg)
      await store.collection("working_memory").updateOne(
        { conversation_id: cid },
        {
          $set: {
            ...owner,
            latest_message_id: msg.id,
            show_ids: reply.cards.map((c) => c.id),
            language: ctx.language,
            updated_at: now(),
          },
        },
        { upsert: true },
      )
      if (remember) await store.collection("episodic_memory").insertOne({ ...record })
      await event(run, "message", { text: reply.text })
      await finish(run, "completed", { telemetry: { ...reply.telemetry, ms: Date.now() - start } })
    })
    if (remember) {
      // Delay only indexing, never a user's next turn. Check ownership again on deletion.
      await indexMemory(record, AbortSignal.timeout(12000)).catch(() => {})
      if (!(await store.collection("episodic_memory").findOne({ id: record.id }))) {
        const { vectorRequest, memory } = await import("../vectors")
        await vectorRequest(memory, "/points/delete?wait=true", { points: [record.id] }).catch(() => {})
      }
    }
  } catch (e) {
    await locked(cid, async () => {
      if (handles.active.get(cid)?.id !== run.id) return
      await pause(cid)
      const message = controller.signal.aborted
        ? "The request timed out. Try a shorter question."
        : e instanceof HttpError
          ? e.message
          : "I couldn’t finish this request. Please try again."
      await finish(run, "failed", {
        error: { message },
        telemetry: { ms: Date.now() - start, error: e instanceof Error ? e.name : "error" },
      })
    })
  } finally {
    clearTimeout(timeout)
  }
}
