import { after, test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { closeDb, db } from "../lib/db"
import { destination } from "../app/login/destination"

assert.match(process.env.MONGO_DB || "", /^pn_test_/, "Run via npm test using an isolated database.")
after(closeDb)

const member = () => ({
  display_name: "Test Fan",
  email: randomUUID() + "@example.test",
  password: "A9z" + randomUUID(),
})

function browser() {
  let cookie = ""
  return async (path: string, input?: unknown, expected = 200, method = "POST") => {
    const response = await fetch(process.env.TEST_URL + "/api/v1/" + path, {
      method,
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(input),
    })
    const session = response.headers.get("set-cookie")
    if (session) cookie = session.split(";")[0]
    assert.equal(response.status, expected, method + " " + path)
    return response.json()
  }
}

test("login and signup preserve local destinations, including a guest's quiz result", () => {
  for (const path of ["/", "/profile", "/works", "/shows/tvmaze-103", "/persona?match=my_result-019"]) {
    assert.equal(destination(path), path)
  }
  for (const path of [
    "https://example.test",
    "//example.test",
    "/\\example.test",
    "/%2fexample.test",
    "/api/v1/auth/me",
    "/logout",
    "/persona?match=1&next=bad",
    ["//example.test"],
  ]) {
    assert.equal(destination(path), "/")
  }
})

test("artist demo choice is validated, optional and stored only on the current account", async () => {
  const request = browser()
  const activate = "auth/artist/activate"
  await request(activate, { plan: "monthly" }, 401)
  const { email, password, display_name } = member()
  const { user } = await request("auth/register", { email, password, display_name }, 201)
  assert.equal(user.role, "fan")
  assert.equal(user.artist_pass_plan, null)
  for (const payload of [
    { plan: "lifetime" },
    { plan: "monthly", card_number: "forbidden" },
    { plan: "yearly", user_id: randomUUID() },
  ]) {
    await request(activate, payload, 422)
  }
  assert.equal((await request("auth/me", undefined, 200, "GET")).user.role, "fan")
  const active = (await request(activate, { plan: "monthly" })).user
  assert.equal(active.role, "artist")
  assert.equal(active.artist_pass_plan, "monthly")
  assert.equal((await request(activate, { plan: "yearly" })).user.artist_pass_plan, "yearly")
  assert.equal((await request(activate)).user.artist_pass_plan, "yearly")
  await request("auth/logout")
  assert.equal((await request("auth/login", { email, password })).user.artist_pass_plan, "yearly")
  const other = (await browser()("auth/register", { ...member(), role: "artist" }, 201)).user
  assert.equal(other.role, "artist")
  assert.equal(other.artist_pass_plan, null)
})

test("guest quiz matches follow signup or login, and never transfer between signed-in accounts", async () => {
  const matches = (await db()).collection("persona_matches")
  const request = browser()
  const first = member()
  const guest = await request("sessions")
  const id = randomUUID()
  await matches.insertOne({ id, user_id: guest.user_id })
  const { user } = await request("auth/register", first, 201)
  assert.equal((await matches.findOne({ id }))?.user_id, user.id)
  await request("auth/register", member(), 201)
  assert.equal((await matches.findOne({ id }))?.user_id, user.id)
  const another = browser()
  const secondGuest = await another("sessions")
  const secondId = randomUUID()
  await matches.insertOne({ id: secondId, user_id: secondGuest.user_id })
  await another("auth/login", { email: first.email, password: first.password })
  assert.equal((await matches.findOne({ id: secondId }))?.user_id, user.id)
})

test("a Python-era artist can sign in without a plan and keep their original account", async () => {
  const request = browser()
  const users = (await db()).collection("users")
  const legacy = {
    id: randomUUID(),
    display_name: "Existing Artist",
    email: member().email,
    role: "artist",
    avatar_url: "https://example.test/portrait.png",
    bio: "A vintage gallery",
    created_at: new Date().toISOString(),
    // Same synthetic Python scrypt vector as the password compatibility unit test.
    password_hash:
      "scrypt$16384$8$1$AAECAwQFBgcICQoLDA0ODw==$-AcigNTDJWoQxFMptEDYwY73Zu4T-moCjeMY-cj9ticuwhUhmN1HGeUqDOfvt3yhoHxencKhxgcGD72zIkQjxA==",
  }
  await users.insertOne(legacy)
  const { user } = await request("auth/login", { email: legacy.email, password: "PlanetTest123" })
  assert.equal(user.id, legacy.id)
  assert.equal(user.role, "artist")
  assert.equal(user.artist_pass_plan, null)
  assert.equal(user.avatar_url, legacy.avatar_url)
  assert.equal(user.password_hash, undefined)
  await request("auth/artist/activate", { plan: "yearly" })
  const updated = await users.findOne({ id: legacy.id })
  assert.equal(updated?.artist_pass_plan, "yearly")
  assert.equal(updated?.password_hash, legacy.password_hash)
  assert.equal(updated?.bio, legacy.bio)
})
