import type { Document } from "mongodb"
import { account } from "../auth"
import { db } from "../db"
import { json } from "../http"
import { contentCard, contentType, page, publicAuthor, visibility, type ContentType } from "./shared"

// Keep the visible originals before counting offsets, including when a work returns to drafts.
function linkedRows(collection: string, user_id?: string): Document[] {
  const join = (type: ContentType) => [
    { $match: { ...(user_id && { user_id }), target_type: type } },
    {
      $lookup: {
        from: type + "s",
        localField: "target_id",
        foreignField: "id",
        pipeline: [{ $match: visibility(type) }, { $unset: "_id" }],
        as: "original",
      },
    },
    { $unwind: "$original" },
  ]
  return [
    ...join("post"),
    { $unionWith: { coll: collection, pipeline: join("artwork") } },
    { $unionWith: { coll: collection, pipeline: join("review") } },
  ]
}

async function linkedCard(record: Document, type: "like" | "repost" | "save", viewer?: string) {
  return {
    type,
    id: record.id,
    created_at: record.created_at,
    ...(type === "repost" && { reposted_by: await publicAuthor(record.user_id) }),
    original: await contentCard(contentType.parse(record.target_type), record.original, viewer),
  }
}

export async function feed(req: Request, path: string[], viewer?: string) {
  const store = await db()
  const { limit, offset } = page(req, 30)
  const paginate = [
    { $sort: { created_at: -1, id: -1 } },
    { $skip: offset },
    { $limit: limit },
    { $unset: "_id" },
  ]
  if (path[0] === "me") {
    const { id: user_id } = await account(req)
    const type = path[1] === "liked" ? "like" : path[1] === "saved" ? "save" : "repost"
    const collection = type === "save" ? "saved_posts" : type + "s"
    const rows = await store
      .collection(collection)
      .aggregate([...linkedRows(collection, user_id), ...paginate])
      .toArray()
    const items = await Promise.all(rows.map((row) => linkedCard(row, type, user_id)))
    return json({ items, limit, offset })
  }
  const rows = await store
    .collection("posts")
    .aggregate([
      { $set: { type: "post" } },
      {
        $unionWith: {
          coll: "reviews",
          pipeline: [
            { $match: visibility("review") },
            { $set: { type: "review", created_at: "$updated_at" } },
          ],
        },
      },
      {
        $unionWith: {
          coll: "artworks",
          pipeline: [{ $match: visibility("artwork") }, { $set: { type: "artwork" } }],
        },
      },
      { $unionWith: { coll: "reposts", pipeline: [...linkedRows("reposts"), { $set: { type: "repost" } }] } },
      ...paginate,
    ])
    .toArray()
  const items = await Promise.all(
    rows.map((row) =>
      row.type === "repost"
        ? linkedCard(row, "repost", viewer)
        : contentCard(contentType.parse(row.type), row, viewer),
    ),
  )
  return json({ items, limit, offset })
}
