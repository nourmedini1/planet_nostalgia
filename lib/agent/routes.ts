import { randomUUID } from "node:crypto"
import { setTimeout as wait } from "node:timers/promises"
import { after } from "next/server"
import { z } from "zod"
import { session } from "../auth"
import { db } from "../db"
import { json, fail, body } from "../http"
import { answer, controls, mutateQuiz, ownedQuiz, publicQuiz } from "./quizzes"
import { recover, owned, start, cancelRun, publicFields } from "./runs"

async function events(req: Request, id: string, uid: string) {
  await owned("runs", id, uid)
  let seq = Math.max(
    Number(req.headers.get("last-event-id") || 0),
    Number(new URL(req.url).searchParams.get("after") || 0),
  )
  if (!Number.isSafeInteger(seq) || seq < 0) fail(400, "Invalid event cursor.")
  const store = await db()
  const encoder = new TextEncoder()
  let closed = false
  const stream = new ReadableStream({
    cancel() {
      closed = true
    },
    async start(controller) {
      let last = Date.now()
      while (!closed && !req.signal.aborted) {
        const run = await owned("runs", id, uid)
        const rows = await store
          .collection("run_events")
          .find({ run_id: id, seq: { $gt: seq } }, { projection: { _id: 0 } })
          .sort({ seq: 1 })
          .toArray()
        if (closed || req.signal.aborted) break
        for (const row of rows) {
          // A reader can observe the terminal event before the final status write.
          if (
            ["completed", "paused", "interrupted", "cancelled", "failed"].includes(row.kind) &&
            ["running", "queued"].includes(run.status)
          )
            break
          seq = row.seq
          controller.enqueue(
            encoder.encode("id: " + seq + "\nevent: " + row.kind + "\ndata: " + JSON.stringify(row) + "\n\n"),
          )
        }
        if (!["running", "queued"].includes(run.status) && seq >= run.event_seq) break
        if (Date.now() - last > 10000) {
          controller.enqueue(encoder.encode(": keep-alive\n\n"))
          last = Date.now()
        }
        await wait(200)
      }
      if (!closed) controller.close()
    },
  })
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  })
}

export async function agentRoutes(req: Request, path: string[]) {
  const [area, id, action] = path
  if (!["conversations", "quizzes", "runs"].includes(area) || path.length > 3) return
  const user = await session(req)
  if (!user) fail(401, "Start a session first.")
  const uid = user.user_id
  await recover()
  const store = await db()
  const get = req.method === "GET",
    post = req.method === "POST"
  if (area === "runs" && id) {
    if (get && !action) return json(await owned("runs", id, uid))
    if (post && action === "cancel") return json(await cancelRun(id, uid))
    if (get && action === "events") return events(req, id, uid)
  }
  if (area === "quizzes" && id) {
    if (get && !action) return json(publicQuiz(await ownedQuiz(id, uid)))
    if (post && ["answers", "actions"].includes(action)) {
      const data = (action === "answers" ? answer : controls).parse(await body(req))
      if (data.quiz_id !== id) fail(422, "Quiz ID mismatch.")
      return json(await mutateQuiz(data, uid))
    }
  }
  if (area !== "conversations") return
  const chats = store.collection(area)
  if (!id) {
    if (get)
      return json({
        conversations: await chats
          .find({ user_id: uid }, publicFields)
          .sort({ updated_at: -1, created_at: -1 })
          .toArray(),
      })
    if (post) {
      const { title } = z
        .object({ title: z.string().trim().max(150).default("New chat") })
        .parse(await body(req))
      const created_at = new Date().toISOString()
      const chat = {
        id: randomUUID(),
        user_id: uid,
        generation: 0,
        title,
        created_at,
        updated_at: created_at,
      }
      await chats.insertOne({ ...chat })
      return json(chat)
    }
    return
  }
  if (post && action === "messages") {
    const data = z
      .object({
        text: z.string().trim().min(1).max(3000),
        resume_activity_id: z.string().max(150).nullish(),
        reply_to: z.string().uuid().optional(),
      })
      .parse(await body(req))
    const { run, execute } = await start(
      id,
      uid,
      data.text,
      data.resume_activity_id || undefined,
      undefined,
      data.reply_to,
    )
    after(execute)
    return json(run, 202)
  }
  if (!get || action) return
  const chat = await owned("conversations", id, uid)
  const owner = { conversation_id: id, user_id: uid }
  const quizzes = await store
    .collection("quiz_sessions")
    .find(owner)
    .sort({ created_at: -1 })
    .limit(10)
    .toArray()
  const activities = await store
    .collection("activities")
    .find(
      { ...owner, status: { $in: ["paused", "active"] } },
      { projection: { _id: 0, id: 1, kind: 1, status: 1 } },
    )
    .sort({ updated_at: -1 })
    .limit(5)
    .toArray()
  const messages = await store
    .collection("messages")
    .find({ conversation_id: id }, publicFields)
    .sort({ created_at: 1, _id: 1 })
    .toArray()
  const latest_run = await store
    .collection("runs")
    .findOne(owner, { ...publicFields, sort: { generation: -1 } })
  return json({ ...chat, messages, latest_run, activities, quizzes: quizzes.map(publicQuiz) })
}
