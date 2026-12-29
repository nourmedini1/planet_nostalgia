import type { Document } from "mongodb"
import { account } from "../auth"
import { db } from "../db"
import { json } from "../http"
import { contentCard, contentType, fields, findContent, page, publicAuthor } from "./shared"

async function linkedCard(record: Document, type: "repost" | "save", viewer?: string) {
  const kind = contentType.parse(record.target_type)
  const original = await findContent(kind, record.target_id)
  if (!original) return null
  return {
    type,
    id: record.id,
    created_at: record.created_at,
    ...(type === "repost" && { reposted_by: await publicAuthor(record.user_id) }),
    original: await contentCard(kind, original, viewer),
  }
}

export async function feed(req: Request, path: string[], viewer?: string) {
  const store = await db()
  const { limit, offset } = page(req, 30)
  if (path[0] === "me") {
    const { id: user_id } = await account(req)
    const saved = path[1] === "saved"
    const rows = await store
      .collection(saved ? "saved_posts" : "reposts")
      .find({ user_id }, fields)
      .sort({ created_at: -1, id: -1 })
      .skip(offset)
      .limit(limit)
      .toArray()
    const items = await Promise.all(rows.map((row) => linkedCard(row, saved ? "save" : "repost", user_id)))
    return json({ items: items.filter(Boolean), limit, offset })
  }
  // Paginate once after combining all four public sources, with a stable sort for ties.
  const rows = await store
    .collection("posts")
    .aggregate([
      { $set: { type: "post" } },
      {
        $unionWith: {
          coll: "reviews",
          pipeline: [{ $match: { is_test: false } }, { $set: { type: "review", created_at: "$updated_at" } }],
        },
      },
      {
        $unionWith: {
          coll: "artworks",
          pipeline: [{ $match: { status: "published" } }, { $set: { type: "artwork" } }],
        },
      },
      { $unionWith: { coll: "reposts", pipeline: [{ $set: { type: "repost" } }] } },
      { $sort: { created_at: -1, id: -1 } },
      { $skip: offset },
      { $limit: limit },
      { $unset: "_id" },
    ])
    .toArray()
  const items = await Promise.all(
    rows.map((row) =>
      row.type === "repost"
        ? linkedCard(row, "repost", viewer)
        : contentCard(contentType.parse(row.type), row, viewer),
    ),
  )
  return json({ items: items.filter(Boolean), limit, offset })
}
