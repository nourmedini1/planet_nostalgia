import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto"
import { promisify } from "node:util"
import { MongoServerError, type Document } from "mongodb"
import { z } from "zod"
import { db } from "./db"
import { body, fail, json } from "./http"
import { checkImage, imageUrl } from "./social/uploads"
import { deleteAccount } from "./social/cleanup"

const derive = promisify(scrypt)
const lifetime = 7 * 24 * 60 * 60
const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .regex(/^[^@\s]+@[^@\s]+\.[^@\s]+$/)
const displayName = z.string().trim().min(2).max(40)
const password = z
  .string()
  .min(10)
  .max(128)
  .regex(/\p{Lu}/u, "Add an uppercase letter to your password.")
  .regex(/\p{Ll}/u, "Add a lowercase letter to your password.")
  .regex(/\p{Nd}/u, "Add a number to your password.")
const confirmation = z.strictObject({ current_password: z.string().min(1).max(128) })
const credentials = z.strictObject({ email, password: z.string().min(1).max(128) })
const registration = credentials.extend({
  password,
  display_name: displayName,
  role: z.enum(["fan", "artist"]).default("fan"),
})
// A pass is just a demo preference. Existing clients can still activate without choosing one.
const activation = z.strictObject({ plan: z.enum(["monthly", "yearly"]).optional() })
const profile = z.strictObject({
  display_name: displayName.optional(),
  bio: z.string().trim().max(500).optional(),
  avatar_url: imageUrl.nullable().optional(),
})

// Python used the same scrypt defaults and URL-safe base64 with padding.
async function hashPassword(value: string) {
  const salt = randomBytes(16)
  const key = (await derive(value, salt, 64)) as Buffer
  return ["scrypt", 16384, 8, 1, salt.toString("base64url"), key.toString("base64url")].join("$")
}

export async function verifyPassword(value: string, encoded: string) {
  const [scheme, n, r, p, salt, digest] = encoded.split("$")
  if (scheme !== "scrypt" || n !== "16384" || r !== "8" || p !== "1" || !salt || !digest) return false
  const expected = Buffer.from(digest, "base64url")
  const actual = (await derive(value, Buffer.from(salt, "base64url"), 64)) as Buffer
  return expected.length === actual.length && timingSafeEqual(actual, expected)
}

const hash = (token: string) => createHash("sha256").update(token).digest("hex")
const readToken = (req: Request) =>
  req.headers.get("cookie")?.match(/(?:^|;\s*)pn_session=([^;]+)/)?.[1] ?? ""

function cookie(res: Response, req: Request, token = "") {
  const secure = new URL(req.url).protocol === "https:" || process.env.PUBLIC_ORIGIN?.startsWith("https://")
  res.headers.set(
    "Set-Cookie",
    `pn_session=${token}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${token ? lifetime : 0}${secure ? "; Secure" : ""}`,
  )
  return res
}

type Session = { user_id: string; account_id?: string }
export async function session(req: Request): Promise<Session | null> {
  const raw = readToken(req)
  if (!raw) return null
  const result = await (
    await db()
  )
    .collection<Session & { token_hash: string; expires_at: Date }>("sessions")
    .findOne(
      { token_hash: hash(raw), expires_at: { $gt: new Date() } },
      { projection: { _id: 0, user_id: 1, account_id: 1 } },
    )
  return result
}

export async function account(req: Request, artist = false) {
  const id = (await session(req))?.account_id
  const user = id && (await (await db()).collection("users").findOne({ id }))
  if (!user) fail(401, "Sign in to continue.")
  if (artist && user.role !== "artist") fail(403, "An artist account is required.")
  return user
}

function ownProfile({
  id,
  email,
  display_name,
  role,
  avatar_url,
  bio,
  created_at,
  artist_pass_plan,
}: Document) {
  return {
    id,
    email,
    display_name,
    role,
    avatar_url,
    bio,
    created_at,
    artist_pass_plan: artist_pass_plan ?? null,
  }
}

async function startSession(req: Request, user?: Document, status = 200) {
  const token = randomBytes(32).toString("base64url")
  const user_id = user?.id ?? randomUUID()
  const store = await db()
  const sessions = store.collection("sessions")
  const previous = user && (await session(req))
  if (previous && !previous.account_id) {
    await store.collection("persona_matches").updateMany({ user_id: previous.user_id }, { $set: { user_id } })
  }
  await sessions.insertOne({
    user_id,
    ...(user && { account_id: user_id }),
    token_hash: hash(token),
    expires_at: new Date(Date.now() + lifetime * 1000),
  })
  if (readToken(req)) await sessions.deleteOne({ token_hash: hash(readToken(req)) })
  return cookie(json(user ? { user: ownProfile(user) } : { user_id, mode: "guest" }, status), req, token)
}

export async function authRoutes(req: Request, path: string[]): Promise<Response | undefined> {
  const route = req.method + " " + path.join("/")
  if (route === "POST sessions") {
    const current = await session(req)
    return current
      ? json({ user_id: current.user_id, mode: current.account_id ? "account" : "guest" })
      : startSession(req)
  }
  if (path[0] !== "auth") return
  const store = await db()
  const users = store.collection("users")
  try {
    if (route === "POST auth/register") {
      const { password, ...fields } = registration.parse(await body(req))
      const timestamp = new Date().toISOString()
      const user = {
        ...fields,
        id: randomUUID(),
        password_hash: await hashPassword(password),
        avatar_url: null,
        bio: "",
        created_at: timestamp,
        updated_at: timestamp,
      }
      await users.insertOne(user)
      return startSession(req, user, 201)
    }
    if (route === "POST auth/login") {
      const values = credentials.parse(await body(req))
      const user = await users.findOne({ email: values.email })
      if (!user || !(await verifyPassword(values.password, user.password_hash)))
        fail(401, "Incorrect email or password.")
      return startSession(req, user)
    }
    if (route === "POST auth/logout") {
      await store.collection("sessions").deleteOne({ token_hash: hash(readToken(req)) })
      return cookie(json({ logged_out: true }), req)
    }

    const user = await account(req)
    if (route === "GET auth/me") return json({ user: ownProfile(user) })
    const update = async (fields: Document) => {
      const updated = await users.findOneAndUpdate(
        { id: user.id, password_hash: user.password_hash },
        { $set: { ...fields, updated_at: new Date().toISOString() } },
        { returnDocument: "after" },
      )
      if (!updated) fail(409, "Account changed. Please sign in again.")
      return json({ user: ownProfile(updated) })
    }
    if (route === "POST auth/artist/activate") {
      const { plan } = activation.parse(await body(req))
      return await update({ role: "artist", ...(plan && { artist_pass_plan: plan }) })
    }
    if (route === "PATCH auth/profile") {
      const changes = profile.parse(await body(req))
      if (!Object.keys(changes).length) fail(422, "Choose a profile field to update.")
      await checkImage(changes.avatar_url, user.id)
      return await update(changes)
    }
    if (["PUT auth/email", "PUT auth/password", "DELETE auth/me"].includes(route)) {
      const values = await body(req)
      const current = confirmation.shape.current_password.parse(values?.current_password)
      if (!(await verifyPassword(current, user.password_hash))) fail(400, "Current password is incorrect.")
      if (route === "DELETE auth/me") {
        confirmation.parse(values)
        await deleteAccount(user.id)
        return cookie(json({ deleted: true }), req)
      }
      if (route === "PUT auth/email") {
        const input = confirmation.extend({ email }).parse(values)
        return await update({ email: input.email })
      }
      const { new_password } = confirmation.extend({ new_password: password }).parse(values)
      if (new_password === current) fail(422, "Choose a different password.")
      await update({ password_hash: await hashPassword(new_password) })
      await store
        .collection("sessions")
        .deleteMany({ account_id: user.id, token_hash: { $ne: hash(readToken(req)) } })
      return json({ password_changed: true })
    }
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000)
      fail(409, "This email is already registered.")
    throw error
  }
}
