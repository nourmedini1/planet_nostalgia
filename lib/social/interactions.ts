import type { Document } from "mongodb"
import { z } from "zod"
import { account } from "../auth"
import { db } from "../db"
import { body, fail, json } from "../http"
import { removeComments } from "./cleanup"
import {
  contentType,
  counts,
  fields,
  now,
  page,
  publicAuthor,
  record,
  requireTarget,
  type Target,
} from "./shared"

const comment = z.strictObject({ text: z.string().trim().min(1).max(2000) })

export async function commentCard(row: Document, viewer?: string, withReplies = false): Promise<Document> {
  const store = await db()
  const target = { target_type: "comment", target_id: row.id }
  const [author, like_count, liked, replies] = await Promise.all([
    publicAuthor(row.user_id),
    store.collection("likes").countDocuments(target),
    viewer && store.collection("likes").findOne({ ...target, user_id: viewer }),
    withReplies
      ? store
          .collection("comments")
          .find({ parent_comment_id: row.id }, fields)
          .sort({ created_at: 1 })
          .toArray()
      : [],
  ])
  return {
    ...row,
    author,
    like_count,
    liked: Boolean(liked),
    replies: await Promise.all(replies.map((r) => commentCard(r, viewer))),
  }
}

async function thread(
  req: Request,
  target: Target,
  viewer?: string,
  parent_comment_id: string | null = null,
) {
  const rows = (await db()).collection("comments")
  if (req.method === "GET") {
    const { limit, offset } = page(req, 50)
    const entries = await rows
      .find({ ...target, parent_comment_id }, fields)
      .sort(parent_comment_id ? { created_at: 1, id: 1 } : { created_at: -1, id: -1 })
      .skip(offset)
      .limit(limit)
      .toArray()
    return json({
      items: await Promise.all(entries.map((row) => commentCard(row, viewer, !parent_comment_id))),
      limit,
      offset,
    })
  }
  if (req.method === "POST") {
    const user = await account(req)
    const values = comment.parse(await body(req))
    const row = { ...record(), ...target, ...values, user_id: user.id, parent_comment_id }
    await rows.insertOne({ ...row })
    return json(await commentCard(row, user.id), 201)
  }
}

export async function commentRoutes(req: Request, path: string[], viewer?: string) {
  const [, id, action] = path
  const rows = (await db()).collection("comments")
  const item = await rows.findOne({ id }, fields)
  if (!item) fail(404, "Comment not found.")
  const target = { target_type: contentType.parse(item.target_type), target_id: item.target_id }
  if (path.length === 3 && action === "replies") {
    await requireTarget(target)
    if (item.parent_comment_id) fail(422, "Reply to a top-level comment.")
    return thread(req, target, viewer, id)
  }
  if (path.length !== 2 || !["PATCH", "DELETE"].includes(req.method)) return
  const user = await account(req)
  if (user.id !== item.user_id) fail(403, "You can only change your own comments.")
  if (req.method === "DELETE") {
    await removeComments([id])
    return json(null, 204)
  }
  await requireTarget(target)
  const changes = { ...comment.parse(await body(req)), updated_at: now() }
  await rows.updateOne({ id, user_id: user.id }, { $set: changes })
  return json(await commentCard({ ...item, ...changes }, viewer))
}

export async function contentRoutes(req: Request, path: string[], viewer?: string) {
  const [, type, target_id, action] = path
  const target: Target = {
    target_type: type === "comment" && action === "likes" ? type : contentType.parse(type),
    target_id,
  }
  await requireTarget(target)
  if (action === "comments") return thread(req, target, viewer)
  if (action === "likes" && req.method === "GET")
    return json({ ...target, ...(await counts(target, viewer)) })
  if (!["likes", "reposts", "saves"].includes(action) || !["POST", "DELETE"].includes(req.method)) return
  const { id: user_id } = await account(req)
  const rows = (await db()).collection(action === "saves" ? "saved_posts" : action)
  const key = { ...target, user_id }
  const add = req.method === "POST"
  const item =
    add &&
    (await rows.findOneAndUpdate(key, { $setOnInsert: record() }, { upsert: true, returnDocument: "after" }))
  if (!add) await rows.deleteOne(key)
  return json(
    {
      ...target,
      ...(await counts(target, user_id)),
      ...(item && { id: item.id, created_at: item.created_at }),
    },
    add ? 201 : 200,
  )
}
