import type { Document } from "mongodb"
import { z } from "zod"
import { account } from "../auth"
import { db } from "../db"
import { body, fail, json } from "../http"
import { removeInteractions } from "./cleanup"
import { contentCard, fields, now, page, record } from "./shared"
import { checkImage, imageUrl, serveImage, upload, videoUrl } from "./uploads"

const tags = z
  .array(z.string().min(1).max(120))
  .max(10)
  .refine((values) => new Set(values).size === values.length, "Duplicate show tag.")
const post = z.strictObject({
  text: z.string().trim().max(4000).optional(),
  video_url: videoUrl.nullable().optional(),
  image_url: imageUrl.nullable().optional(),
  show_ids: tags.optional(),
})
const artwork = z.strictObject({
  title: z.string().trim().min(1).max(150),
  description: z.string().trim().max(2000).optional(),
  image_url: imageUrl,
  show_ids: tags.optional(),
  status: z.enum(["draft", "published"]).optional(),
})

async function validateLinks(values: Document, user_id: string, isArt: boolean) {
  if (!isArt) {
    if (!values.text && !values.image_url && !values.video_url) fail(422, "Add text, a picture or a video.")
    if (values.image_url && values.video_url) fail(422, "Choose one picture or one video.")
  }
  await checkImage(values.image_url, user_id)
  if (values.video_url) await checkImage(values.video_url, user_id, "video")
  if (values.show_ids?.length) {
    const count = await (await db()).collection("shows").countDocuments({ id: { $in: values.show_ids } })
    if (count !== values.show_ids.length) fail(404, "Unknown show tag.")
  }
}

export async function postRoutes(req: Request, path: string[], viewer?: string) {
  const own = path[0] === "me"
  const [name, id] = own ? path.slice(1) : path
  if (path.length > (own ? 3 : 2)) return
  if (name === "uploads" && !own) {
    if (id && req.method === "GET") return serveImage(id, viewer, req.headers.get("range"))
    if (!id && req.method === "POST") return upload(req, (await account(req)).id)
    return
  }
  if (!["posts", "artworks"].includes(name)) return
  const isArt = name === "artworks"
  const type = isArt ? "artwork" : "post"
  const owner = isArt ? "artist_id" : "user_id"
  const rows = (await db()).collection(name)
  const method = req.method
  if (method === "GET") {
    const query: Document = {}
    if (own) query[owner] = (await account(req, isArt)).id
    else if (isArt) query.status = "published"
    if (id) {
      const item = await rows.findOne({ id }, fields)
      if (
        !item ||
        (own && item[owner] !== viewer) ||
        (isArt && item.status !== "published" && item[owner] !== viewer)
      ) {
        fail(404, "Content not found.")
      }
      return json(await contentCard(type, item, viewer))
    }
    const params = new URL(req.url).searchParams
    if (params.get("show_id")) query.show_ids = params.get("show_id")
    if (!own && params.get("author_id")) query[owner] = params.get("author_id")
    if (own && isArt && params.get("status"))
      query.status = z.enum(["draft", "published"]).parse(params.get("status"))
    const { limit, offset } = page(req)
    const items = await rows
      .find(query, fields)
      .sort({ created_at: -1, id: -1 })
      .skip(offset)
      .limit(limit)
      .toArray()
    return json({
      items: await Promise.all(items.map((item) => contentCard(type, item, viewer))),
      limit,
      offset,
    })
  }
  if (isArt !== own) return
  const user = await account(req, isArt)
  const schema = isArt ? artwork : post
  if (!id && method === "POST") {
    const values = schema.parse(await body(req))
    await validateLinks(values, user.id, isArt)
    const item = {
      ...record(),
      [owner]: user.id,
      show_ids: [],
      updated_at: now(),
      ...(isArt && { status: "draft", description: "" }),
      ...values,
    }
    await rows.insertOne({ ...item })
    return json(await contentCard(type, item, user.id), 201)
  }
  if (!id || !["PATCH", "DELETE"].includes(method)) return
  const item = await rows.findOne({ id }, fields)
  if (!item) fail(404, "Content not found.")
  if (item[owner] !== user.id) fail(403, "You can only change your own content.")
  if (method === "DELETE") {
    await rows.deleteOne({ id, [owner]: user.id })
    await removeInteractions(type, [id])
    return json(null, 204)
  }
  const values = schema.partial().parse(await body(req))
  if (!Object.keys(values).length) fail(422, "Choose a field to update.")
  // Check the final state, including attachments retained by a partial edit.
  await validateLinks({ ...item, ...values }, user.id, isArt)
  const updated = await rows.findOneAndUpdate(
    { id, [owner]: user.id, updated_at: item.updated_at },
    { $set: { ...values, updated_at: now() } },
    { returnDocument: "after", ...fields },
  )
  if (!updated) fail(409, "Content changed. Refresh and try again.")
  if (isArt && updated.status === "draft") {
    const store = await db()
    const target = { target_type: type, target_id: id }
    await store.collection("reposts").deleteMany(target)
    await store.collection("saved_posts").deleteMany(target)
  }
  return json(await contentCard(type, updated, user.id))
}
