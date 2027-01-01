import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { closeDb, db } from "../lib/db"

assert.match(process.env.MONGO_DB || "", /^pn_test_/, "Run via npm test using an isolated database.")
const draft = "/persona/match"
const saved = "/me/persona/match"
const answers = { color: "periwinkle", hobby: "clockmaking", snack: "marzipan" }
const credentials = () => ({ email: randomUUID() + "@example.test", password: "Test5" + randomUUID() })

// Each browser has a separate cookie jar, including session rotation at sign-in.
function browser() {
  let cookie = ""
  return async (method: string, path: string, input?: unknown, expected = 200) => {
    const response = await fetch(process.env.TEST_URL + "/api/v1" + path, {
      method,
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(input),
    })
    assert.equal(response.status, expected, method + " " + path + " returned " + response.status)
    cookie = response.headers.get("set-cookie")?.split(";")[0] ?? cookie
    return response.json()
  }
}

const show_id = randomUUID()
const actor = { kind: "actor", url: "https://example.test/actor.jpg" }
const portrait = { kind: "character", url: "https://example.test/character.jpg" }
const poster = { kind: "poster", url: "https://example.test/poster.jpg" }
before(async () => {
  const store = await db()
  await store.collection("shows").insertOne({ id: show_id, title: "Tempo Town", images: [actor, poster] })
  await store.collection("characters").insertMany([
    {
      id: randomUUID(),
      show_id,
      name: "Tick",
      description: "Loves periwinkle, clockmaking and marzipan.",
      images: [actor],
      voice_actors: [{ name: "Test Actor", image: actor.url }],
    },
    {
      id: randomUUID(),
      show_id,
      name: "Tock",
      description: "Enjoys bookbinding and kumquats.",
      images: [actor, portrait],
    },
  ])
})
after(async () => {
  const store = await db()
  await store.collection("characters").deleteMany({ show_id })
  await store.collection("shows").deleteOne({ id: show_id })
  await closeDb()
})

test("persona rejects missing sessions, empty, oversized and extra answers", async () => {
  const guest = browser()
  await guest("POST", draft, answers, 401)
  await guest("POST", "/sessions")
  await guest("POST", draft, {}, 422)
  for (const invalid of [{ snack: " " }, { hobby: "a".repeat(101) }, { title: "Force this result" }]) {
    await guest("POST", draft, { ...answers, ...invalid }, 422)
  }
})

test("guests can read only their own matches and never receive actor photos as portraits", async () => {
  const guest = browser()
  const other = browser()
  await guest("POST", "/sessions")
  await other("POST", "/sessions")
  const match = await guest("POST", draft, answers)
  assert.equal(match.character.name, "Tick")
  assert.deepEqual(match.character.images, [])
  assert.deepEqual(match.show.images, [poster])
  assert.ok(!JSON.stringify(match).includes(actor.url))
  assert.deepEqual(await guest("GET", draft + "/" + match.id), match)
  await other("GET", draft + "/" + match.id, undefined, 404)
  await guest("POST", saved, { id: match.id }, 401)
  const second = await guest("POST", draft, { ...answers, hobby: "bookbinding", snack: "kumquats" })
  assert.equal(second.character.name, "Tock")
  assert.deepEqual(second.character.images, [portrait])
})

test("signup and login preserve guest matches, with explicit saves isolated by account", async () => {
  const owner = browser()
  const other = browser()
  const account = credentials()
  await owner("POST", "/sessions")
  const first = await owner("POST", draft, answers)
  const { user } = await owner("POST", "/auth/register", { ...account, display_name: "Test Fan" }, 201)
  assert.deepEqual(await owner("GET", draft + "/" + first.id), first)
  await owner("GET", saved, undefined, 404)
  await owner("POST", saved, { id: first.id, title: "Forged" }, 422)
  assert.deepEqual(await owner("POST", saved, { id: first.id }), first)
  await other("POST", "/auth/register", { ...credentials(), display_name: "Other Fan" }, 201)
  await other("GET", draft + "/" + first.id, undefined, 404)
  await other("POST", saved, { id: first.id }, 404)
  await other("GET", saved, undefined, 404)

  await owner("POST", "/auth/logout")
  await owner("POST", "/sessions")
  const second = await owner("POST", draft, answers)
  await owner("POST", "/auth/login", account)
  assert.deepEqual(await owner("GET", saved), first)
  assert.deepEqual(await owner("POST", saved, { id: second.id }), second)
  const store = await db()
  const filter = { user_id: user.id }
  assert.equal(await store.collection("saved_matches").countDocuments(filter), 1)
  await store.collection("persona_matches").updateMany(filter, { $set: { expires_at: new Date(0) } })
  await owner("GET", draft + "/" + second.id, undefined, 404)
  await owner("POST", saved, { id: first.id }, 404)
  const fresh = browser()
  await fresh("POST", "/auth/login", account)
  assert.deepEqual(await fresh("GET", saved), second)
  await fresh("DELETE", "/auth/me", { current_password: account.password })
  for (const name of ["persona_matches", "saved_matches"]) {
    assert.equal(await store.collection(name).countDocuments(filter), 0)
  }
})
