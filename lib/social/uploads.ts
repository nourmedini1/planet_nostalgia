import { randomUUID } from "node:crypto"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import sharp from "sharp"
import { z } from "zod"
import { checkVideo, videoRange } from "./video"
import { db } from "../db"
import { fail, json } from "../http"

const limit = 5 * 1024 * 1024
const videoLimit = 15 * 1024 * 1024
const prefix = "/api/v1/uploads/"
// Uploads are runtime data. Never bundle local files into the server build.
const file = (id: string, video = false) =>
  join(
    /* turbopackIgnore: true */ process.env.UPLOAD_DIR || ".uploads",
    z.uuid().parse(id) + (video ? ".mp4" : ".webp"),
  )
export const videoUrl = z
  .string()
  .refine(
    (value) => value.startsWith(prefix) && z.uuid().safeParse(value.slice(prefix.length)).success,
    "Choose an uploaded video.",
  )

export const imageUrl = z
  .string()
  .max(2048)
  .refine((value) => {
    if (value.startsWith(prefix)) return z.uuid().safeParse(value.slice(prefix.length)).success
    if (!URL.canParse(value)) return false
    const url = new URL(value)
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password
  }, "Choose an image URL or an uploaded image.")

export async function checkImage(
  url: string | null | undefined,
  user_id: string,
  kind: "image" | "video" = "image",
) {
  if (!url?.startsWith(prefix)) return
  const record = await (await db()).collection("uploads").findOne({ id: url.slice(prefix.length), user_id })
  if (!record || (record.type === "video/mp4") !== (kind === "video"))
    fail(422, "Use your own uploaded " + kind + ".")
}

async function parseFile(req: Request) {
  const size = Number(req.headers.get("content-length"))
  if (!size || size > videoLimit + 16384) fail(413, "Upload one image up to 5 MB or an MP4 up to 15 MB.")
  const data = await req.formData().catch(() => fail(422, "Expected a multipart upload."))
  const image = data.get("file")
  if (!image || typeof image === "string" || !image.size)
    fail(422, "Provide an attachment in the file field.")
  if (image.type === "video/mp4") {
    if (image.size > videoLimit) fail(413, "Videos must be at most 15 MB.")
    const bytes = Buffer.from(await image.arrayBuffer())
    checkVideo(bytes)
    return { bytes, type: "video/mp4" }
  }
  if (image.size > limit) fail(413, "Images must be at most 5 MB.")
  try {
    const decoded = sharp(Buffer.from(await image.arrayBuffer()), { limitInputPixels: 16000000 })
    const metadata = await decoded.metadata()
    if (["jpeg", "png", "webp"].includes(metadata.format) && image.type === "image/" + metadata.format) {
      const bytes = await decoded
        .rotate()
        .resize(2048, 2048, { fit: "inside", withoutEnlargement: true })
        .webp()
        .toBuffer()
      return { bytes, type: "image/webp" }
    }
  } catch {
    // Malformed or oversized images are rejected with the same public error.
  }
  fail(422, "Provide a valid JPEG, PNG or WebP image up to 16 megapixels.")
}

export async function upload(req: Request, user_id: string) {
  const { bytes, type } = await parseFile(req)
  const id = randomUUID()
  await mkdir(process.env.UPLOAD_DIR || ".uploads", { recursive: true })
  await writeFile(file(id, type === "video/mp4"), bytes, { flag: "wx", mode: 0o600 })
  try {
    await (
      await db()
    )
      .collection("uploads")
      .insertOne({ id, user_id, type, created_at: new Date().toISOString() })
  } catch (error) {
    await removeFile(id)
    throw error
  }
  return json({ id, type, url: prefix + id }, 201)
}

export async function serveImage(id: string, viewer?: string, range: string | null = null) {
  const store = await db()
  const record = await store.collection("uploads").findOne({ id })
  if (!record) fail(404, "Attachment not found.")
  if (viewer !== record.user_id) {
    const url = prefix + id
    const visible =
      (await store.collection("posts").findOne({ $or: [{ image_url: url }, { video_url: url }] })) ||
      (await store.collection("artworks").findOne({ image_url: url, status: "published" })) ||
      (await store.collection("users").findOne({ avatar_url: url }))
    if (!visible) fail(404, "Attachment not found.")
  }
  const video = record.type === "video/mp4"
  const data = await readFile(/* turbopackIgnore: true */ file(id, video)).catch(() =>
    fail(404, "Attachment not found."),
  )
  const headers = new Headers({
    "Content-Type": video ? "video/mp4" : "image/webp",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  })
  if (video) headers.set("Accept-Ranges", "bytes")
  if (video && range) {
    const part = videoRange(range, data.length)
    if (!part) {
      headers.set("Content-Range", "bytes */" + data.length)
      return new Response(null, { status: 416, headers })
    }
    const { start, end } = part
    headers.set("Content-Range", "bytes " + start + "-" + end + "/" + data.length)
    headers.set("Content-Length", String(end - start + 1))
    return new Response(new Uint8Array(data.subarray(start, end + 1)), { status: 206, headers })
  }
  headers.set("Content-Length", String(data.length))
  return new Response(new Uint8Array(data), { headers })
}

export const removeFile = (id: string) =>
  Promise.all([false, true].map((video) => rm(file(id, video), { force: true })))
