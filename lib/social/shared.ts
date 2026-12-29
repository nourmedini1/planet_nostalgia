import { randomUUID } from "node:crypto"
import type { Document } from "mongodb"
import { z } from "zod"
import { db } from "../db"
import { fail } from "../http"

export const now = () => new Date().toISOString()
export const record = () => ({ id: randomUUID(), created_at: now() })
export const fields = { projection: { _id: 0 } }
export const contentType = z.enum(["post", "review", "artwork"])
export type ContentType = z.infer<typeof contentType>
export type Target = { target_type: ContentType | "comment"; target_id: string }

export function page(req: Request, fallback = 20, max = 100) {
  const query = new URL(req.url).searchParams
  return {
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(max)
      .parse(query.get("limit") ?? fallback),
    offset: z.coerce
      .number()
      .int()
      .nonnegative()
      .max(100000)
      .parse(query.get("offset") ?? 0),
  }
}

export async function publicAuthor(id: string) {
  const user = await (
    await db()
  )
    .collection("users")
    .findOne({ id }, { projection: { display_name: 1, avatar_url: 1 } })
  return { id, display_name: user?.display_name ?? "Community member", avatar_url: user?.avatar_url ?? null }
}

export async function findContent(type: ContentType, id: string) {
  const query =
    type === "review" ? { id, is_test: false } : type === "artwork" ? { id, status: "published" } : { id }
  return (await db()).collection(type + "s").findOne(query, fields)
}

export async function requireTarget(target: Target) {
  if (target.target_type === "comment") {
    const comment = await (await db()).collection("comments").findOne({ id: target.target_id })
    if (!comment || !(await findContent(contentType.parse(comment.target_type), comment.target_id))) {
      fail(404, "Comment not found.")
    }
  } else if (!(await findContent(target.target_type, target.target_id))) fail(404, "Content not found.")
}

export async function counts(target: Target, viewer?: string) {
  const store = await db()
  const check = (name: string) =>
    viewer
      ? store
          .collection(name)
          .findOne({ ...target, user_id: viewer }, { projection: { _id: 1 } })
          .then(Boolean)
      : false
  const [like_count, liked, comment_count, repost_count, reposted, saved] = await Promise.all([
    store.collection("likes").countDocuments(target),
    check("likes"),
    store.collection("comments").countDocuments(target),
    store.collection("reposts").countDocuments(target),
    check("reposts"),
    check("saved_posts"),
  ])
  return { like_count, liked, comment_count, repost_count, reposted, saved }
}

export async function contentCard(type: ContentType, item: Document, viewer?: string) {
  const target = { target_type: type, target_id: item.id }
  const showIds: string[] = item.show_ids ?? (item.show_id ? [item.show_id] : [])
  const [author, activity, shows] = await Promise.all([
    publicAuthor(item.artist_id ?? item.user_id),
    counts(target, viewer),
    showIds.length
      ? (await db())
          .collection("shows")
          .find({ id: { $in: showIds } }, { projection: { id: 1, title: 1, _id: 0 } })
          .toArray()
      : [],
  ])
  const result = { ...item, type, author, ...activity, shows, show_title: shows[0]?.title }
  return result
}
