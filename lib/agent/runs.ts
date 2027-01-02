import { randomUUID } from "node:crypto"
import { db } from "../db"
import { fail, HttpError } from "../http"
import type { ToolContext } from "../context"
import { guide, type Reply } from "./guide"
import { locked, handles } from "./locks"
import { mutateQuiz, publicQuiz } from "./quizzes"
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

function language(text: string, previous: ToolContext["language"] = "en"): ToolContext["language"] {
  if (/[\u0600-\u06ff]/.test(text)) return "ar"
  if (
    /\b(je|dessin|avec|elle|dans|une|cherche|quel|série|souviens|bonjour|pour|reprendre|moi|merci|voir|regarder|donne|est|ça|peux|oui|non|personnage|affiche|aussi|autre|sais|était)\b|[àâçêîôù]/i.test(
      text,
    )
  )
    return "fr"
  if (
    /\b(i|what|watch|show|who|hello|where|why|the|is|it|another|thanks|yes|no|please|can|about|tell|which|give|how|want|find|again)\b/i.test(
      text,
    )
  )
    return "en"
  return previous
}
const stop = /^(?:stop|cancel|cancel (?:the|this) (?:quiz|search)|annule[r]?|arrête|توقف|ألغ|إلغاء)[.!\s]*$/iu
const continuing = /^(?:resume|continue|reprendre|reprends|استأنف|واصل)(?:\s|$)/i
const pauseQuiz =
  /^(?:pause(?: (?:the |my )?quiz)?|pause du quiz|mets le quiz en pause|أوقف المسابقة مؤقتا)[.!\s]*$/iu
const resumeQuiz =
  /^(?:resume|continue|reprends|reprendre|استأنف|واصل) (?:(?:the |my |le )?quiz|المسابقة)[.!\s]*$/iu
function chosenOption(text: string, options: string[]) {
  const match = /^(?:(?:option|answer|réponse|choix|الخيار)\s+)?([a-d1-4١-٤])[.)!\s]*$/iu.exec(text)
  if (match) return "abcd1234١٢٣٤".indexOf(match[1].toLowerCase()) % 4
  return options.findIndex((o) => o.trim().toLowerCase() === text.toLowerCase())
}
type QuizTurn = { quiz: Row; option: number; action: "pause" | "resume" | "answer" }
async function quizReply({ quiz, option, action }: QuizTurn, ctx: ToolContext): Promise<Reply> {
  const q =
    action === "answer"
      ? await mutateQuiz(
          { quiz_id: quiz.id, question_id: quiz.questions[quiz.answers.length].id, option },
          ctx.userId,
          ctx,
        )
      : publicQuiz({ ...quiz, status: action === "resume" ? "active" : "paused" })
  const feedback = {
    pause: { en: "Quiz paused.", fr: "Quiz en pause.", ar: "تم إيقاف المسابقة مؤقتًا." },
    resume: {
      en: "Let’s pick up where you left off.",
      fr: "On reprend là où tu en étais.",
      ar: "لنكمل من حيث توقفنا.",
    },
    right: { en: "That’s right!", fr: "Bonne réponse !", ar: "إجابة صحيحة!" },
    wrong: { en: "Not quite.", fr: "Pas tout à fait.", ar: "إجابة غير صحيحة." },
  }
  const key = action === "answer" ? (q.last_feedback.correct ? "right" : "wrong") : action
  return {
    text: feedback[key][ctx.language] + " " + q.score + "/" + q.total,
    cards: [],
    sources: [],
    quiz_id: q.id,
    telemetry: {
      route: "quiz",
      tools: [{ name: action === "answer" ? "answer_quiz" : "quiz_action", ok: true }],
    },
  }
}
type Runner = typeof guide

export async function start(
  cid: string,
  userId: string,
  text: string,
  resume?: string,
  runner: Runner = guide,
  replyTo?: string,
) {
  const store = await db()
  return locked(cid, async () => {
    await owned("conversations", cid, userId)
    const owner = { conversation_id: cid, user_id: userId }
    // Check under the same lock as start/interrupt so a double click or another tab
    // cannot submit an outdated choice and abort the new turn.
    if (replyTo) {
      const latest = await store
        .collection("messages")
        .findOne({ conversation_id: cid }, { sort: { created_at: -1, _id: -1 } })
      if (resume || latest?.role !== "assistant" || latest.id !== replyTo || !latest.options?.includes(text))
        fail(409, "This question has already changed. Reopen the latest message.")
    }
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
    const options = quiz?.questions[quiz.answers.length]?.options ?? []
    const option = chosenOption(text, options)
    const keep = !!quiz && option >= 0 && option < options.length && !resume && !replyTo
    let direct: QuizTurn | undefined
    if (keep && !handles.active.has(cid)) direct = { quiz, option, action: "answer" }
    else if (quiz && pauseQuiz.test(text)) direct = { quiz, option, action: "pause" }
    if (resumeQuiz.test(text) && !resume) {
      const paused = await store
        .collection("quiz_sessions")
        .find({ ...owner, status: "paused" })
        .limit(2)
        .toArray()
      if (paused.length === 1 && !quiz) resume = paused[0].id
    }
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
    if (resume) {
      const resumed = await store
        .collection("quiz_sessions")
        .findOne({ ...owner, id: resume, status: "active" })
      if (resumed) direct = { quiz: resumed, option: -1, action: "resume" }
    }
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
    const memory = await store.collection("working_memory").findOne(owner)
    const ctx: ToolContext = {
      userId,
      conversationId: cid,
      runId: run.id,
      signal: controller.signal,
      language: language(text, memory?.language),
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
    const action = direct
    const handle = runner === guide && action ? async () => quizReply(action, ctx) : runner
    return { run, execute: () => execute(run, text, ctx, controller, resume, handle, waiting) }
  })
}

async function execute(
  run: Row,
  text: string,
  ctx: ToolContext,
  controller: AbortController,
  resume: string | undefined,
  runner: Runner,
  waiting?: Row | null,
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
    const remember =
      process.env.OPENROUTER_API_KEY &&
      !reply.clarification &&
      reply.focus?.length &&
      !reply.quiz_id &&
      !stop.test(text)
    await locked(cid, async () => {
      await ctx.check()
      const moreClues =
        reply.clarification || reply.telemetry.tools?.some((t: Row) => t.name === "identify_show" && t.ok)
      const saved = resume ? await store.collection("activities").findOne({ ...owner, id: resume }) : waiting
      const clues = [saved?.text, resume ? null : text].filter(Boolean).join("\n").slice(-3000)
      await store.collection("activities").updateOne(
        { id: run.id },
        {
          $set: {
            status: reply.clarification ? "active" : "completed",
            waiting_for_clue: !!reply.clarification,
            ...(reply.clarification && clues ? { text: clues } : {}),
            updated_at: now(),
          },
        },
      )
      // A follow-up replaces its previous checkpoint. A different topic leaves it paused.
      if (waiting && !resume && moreClues)
        await store
          .collection("activities")
          .updateOne({ ...owner, id: waiting.id, status: "paused" }, { $set: { status: "completed" } })
      if (resume)
        await store
          .collection("activities")
          .updateOne({ ...owner, id: resume }, { $set: { status: "completed" } })
      const msg = {
        id: randomUUID(),
        role: "assistant",
        content: reply.text,
        presentation_version: 1,
        cards: reply.cards,
        ...(reply.quiz_id ? { quiz_id: reply.quiz_id } : {}),
        ...(reply.options?.length ? { options: reply.options } : {}),
        sources: reply.sources,
        conversation_id: cid,
        run_id: run.id,
        created_at: now(),
      }
      await store.collection("messages").insertOne(msg)
      const memory = await store.collection("working_memory").findOne(owner)
      const focus =
        reply.focus ?? (reply.cards.length ? reply.cards.map(({ id, title }) => ({ id, title })) : undefined)
      const shown = [
        ...new Set([
          ...(memory?.shown_ids ?? []),
          ...reply.cards.filter((c) => !c.portraits_only).map((c) => c.id),
        ]),
      ]
      await store.collection("working_memory").updateOne(
        { conversation_id: cid },
        {
          $set: {
            ...owner,
            latest_message_id: msg.id,
            ...(focus ? { focus, show_ids: focus.map((c) => c.id) } : {}),
            shown_ids: shown.slice(-40),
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
