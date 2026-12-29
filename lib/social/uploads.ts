import { randomUUID } from "node:crypto"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import sharp from "sharp"
import { z } from "zod"
import { db } from "../db"
import { fail, json } from "../http"

const limit = 5 * 1024 * 1024
const prefix = "/api/v1/uploads/"
const file = (id: string) => join(process.env.UPLOAD_DIR || ".uploads", z.uuid().parse(id) + ".webp")

export const imageUrl = z
  .string()
  .max(2048)
  .refine((value) => {
    if (value.startsWith(prefix)) return z.uuid().safeParse(value.slice(prefix.length)).success
    if (!URL.canParse(value)) return false
    const url = new URL(value)
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password
  }, "Choose an image URL or an uploaded image.")

export async function checkImage(url: string | null | undefined, user_id: string) {
  if (!url?.startsWith(prefix)) return
  const record = await (await db()).collection("uploads").findOne({ id: url.slice(prefix.length), user_id })
  if (!record) fail(422, "Use an image you uploaded.")
}

async function parseFile(req: Request) {
  const size = Number(req.headers.get("content-length"))
  if (!size || size > limit + 16384) fail(413, "Upload a single image of at most 5 MB.")
  const data = await req.formData().catch(() => fail(422, "Expected a multipart image upload."))
  const image = data.get("file")
  if (!image || typeof image === "string" || !image.size) fail(422, "Provide an image in the file field.")
  if (image.size > limit) fail(413, "Images must be at most 5 MB.")
  try {
    const decoded = sharp(Buffer.from(await image.arrayBuffer()), { limitInputPixels: 16000000 })
    const metadata = await decoded.metadata()
    if (["jpeg", "png", "webp"].includes(metadata.format) && image.type === "image/" + metadata.format) {
      return await decoded
        .rotate()
        .resize(2048, 2048, { fit: "inside", withoutEnlargement: true })
        .webp()
        .toBuffer()
    }
  } catch {
    // Malformed or oversized images are rejected with the same public error.
  }
  fail(422, "Provide a valid JPEG, PNG or WebP image up to 16 megapixels.")
}

export async function upload(req: Request, user_id: string) {
  const bytes = await parseFile(req)
  const id = randomUUID()
  await mkdir(process.env.UPLOAD_DIR || ".uploads", { recursive: true })
  await writeFile(file(id), bytes, { flag: "wx", mode: 0o600 })
  try {
    await (await db()).collection("uploads").insertOne({ id, user_id, created_at: new Date().toISOString() })
  } catch (error) {
    await removeFile(id)
    throw error
  }
  return json({ id, url: prefix + id }, 201)
}

export async function serveImage(id: string, viewer?: string) {
  const store = await db()
  const record = await store.collection("uploads").findOne({ id })
  if (!record) fail(404, "Image not found.")
  if (viewer !== record.user_id) {
    const url = prefix + id
    const visible =
      (await store.collection("posts").findOne({ image_url: url })) ||
      (await store.collection("artworks").findOne({ image_url: url, status: "published" })) ||
      (await store.collection("users").findOne({ avatar_url: url }))
    if (!visible) fail(404, "Image not found.")
  }
  const data = await readFile(file(id)).catch(() => fail(404, "Image not found."))
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}

export const removeFile = (id: string) => rm(file(id), { force: true })
