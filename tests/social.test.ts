import { test } from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import sharp from "sharp"
import { verifyPassword } from "../lib/auth"

const password = "SchoolProject5" + randomUUID()
const address = () => randomUUID() + "@example.test"

function browser() {
  let cookie = ""
  async function request(method: string, path: string, input?: unknown, expected = 200) {
    const headers = new Headers({ cookie })
    if (input && !(input instanceof FormData)) headers.set("content-type", "application/json")
    const response = await fetch(process.env.TEST_URL + "/api/v1" + path, {
      method,
      headers,
      body: input instanceof FormData ? input : JSON.stringify(input),
    })
    const updated = response.headers.get("set-cookie")
    if (updated) {
      assert.match(updated, /HttpOnly/i)
      assert.match(updated, /SameSite=Strict/i)
      cookie = updated.split(";")[0]
    }
    assert.equal(response.status, expected, method + " " + path + " returned " + response.status)
    if (expected === 204) return
    if (response.headers.get("content-type") === "image/webp") return response.arrayBuffer()
    const output = await response.json()
    assert.doesNotMatch(JSON.stringify(output), /password_hash|token_hash/)
    return output
  }
  const register = (name: string, role = "fan", email = address()) =>
    request("POST", "/auth/register", { display_name: name, email, password, role }, 201)
  return { request, register }
}

test("verifies the legacy Python scrypt encoding, including URL-safe padding", async () => {
  // Synthetic test vector from hashlib.scrypt with bytes(range(16)) as the salt.
  const fixture =
    "scrypt$16384$8$1$AAECAwQFBgcICQoLDA0ODw==$-AcigNTDJWoQxFMptEDYwY73Zu4T-moCjeMY-cj9ticuwhUhmN1HGeUqDOfvt3yhoHxencKhxgcGD72zIkQjxA=="
  assert.equal(await verifyPassword("PlanetTest123", fixture), true)
  assert.equal(await verifyPassword("WrongPassword", fixture), false)
})

test("guest, account, password rotation, email change and deletion boundaries", async () => {
  const a = browser(),
    other = browser()
  const guest = await a.request("POST", "/sessions")
  await a.request("GET", "/auth/me", undefined, 401)
  await a.request("POST", "/posts", { text: "Denied" }, 401)
  const email = address()
  const { user } = await a.register("  Fan One  ", "fan", " " + email.toUpperCase() + " ")
  assert.equal(user.email, email)
  assert.equal(user.display_name, "Fan One")
  assert.notEqual(user.id, guest.user_id)
  assert.equal((await a.request("POST", "/sessions")).user_id, user.id)
  await other.request("POST", "/auth/register", { display_name: "Taken", email, password }, 409)
  await other.request("POST", "/auth/login", { email, password })
  await a.request("PATCH", "/auth/profile", { role: "artist" }, 422)
  await a.request("PATCH", "/auth/profile", { avatar_url: "javascript:alert(1)" }, 422)
  assert.equal((await a.request("PATCH", "/auth/profile", { bio: " My story " })).user.bio, "My story")
  const changed = address()
  await a.request("PUT", "/auth/email", { email: changed, current_password: "wrong" }, 400)
  assert.equal(
    (await a.request("PUT", "/auth/email", { email: changed, current_password: password })).user.email,
    changed,
  )
  const new_password = password + "2"
  await a.request("PUT", "/auth/password", { current_password: password, new_password })
  await other.request("GET", "/auth/me", undefined, 401)
  await a.request("POST", "/auth/logout")
  await a.request("POST", "/auth/login", { email: changed, password }, 401)
  await a.request("POST", "/auth/login", { email: changed, password: new_password })
  await a.request("DELETE", "/auth/me", { current_password: "wrong" }, 400)
  await a.request("DELETE", "/auth/me", { current_password: new_password })
  await a.request("GET", "/auth/me", undefined, 401)
  await a.request("POST", "/auth/login", { email: changed, password: new_password }, 401)
})

test("public posts, comments, replies, likes, saved posts, reposts and pagination", async () => {
  const a = browser(),
    b = browser()
  const { user } = await a.register("Alice")
  await b.register("Bob")
  const first = await a.request("POST", "/posts", { text: "Share a childhood favorite!" }, 201)
  const second = await b.request("POST", "/posts", { text: "A cartoon from 1998" }, 201)
  const target = "/content/post/" + first.id
  await b.request("PATCH", "/posts/" + first.id, { text: "Changed" }, 403)
  await b.request("DELETE", "/posts/" + first.id, undefined, 403)
  assert.equal((await a.request("PATCH", "/posts/" + first.id, { text: "Revised" })).text, "Revised")
  await a.request("POST", "/posts", { text: "   " }, 422)
  const repeated = await Promise.all(
    [1, 2, 3].map(() => b.request("POST", target + "/likes", undefined, 201)),
  )
  assert.ok(repeated.every((item) => item.like_count === 1 && item.liked))
  assert.equal((await b.request("DELETE", target + "/likes")).like_count, 0)
  const root = await b.request("POST", target + "/comments", { text: "I remember this!" }, 201)
  const reply = await a.request("POST", "/comments/" + root.id + "/replies", { text: "Same!" }, 201)
  await b.request("POST", "/comments/" + reply.id + "/replies", { text: "Nested" }, 422)
  await a.request("POST", "/content/comment/" + root.id + "/likes", undefined, 201)
  await a.request("PATCH", "/comments/" + root.id, { text: "Wrong user" }, 403)
  await b.request("PATCH", "/comments/" + root.id, { text: "Edited" })
  const thread = (await a.request("GET", target + "/comments")).items[0]
  assert.equal(thread.like_count, 1)
  assert.equal(thread.text, "Edited")
  assert.equal(thread.replies[0].id, reply.id)
  await a.request("DELETE", "/comments/" + reply.id, undefined, 204)
  for (const kind of ["saves", "reposts"]) {
    const result = await b.request("POST", target + "/" + kind, undefined, 201)
    assert.equal((await b.request("POST", target + "/" + kind, undefined, 201)).id, result.id)
  }
  assert.equal((await b.request("GET", "/me/saved")).items[0].original.author.id, user.id)
  assert.equal((await a.request("GET", "/me/saved")).items.length, 0)
  assert.equal((await b.request("GET", "/me/feed")).items[0].original.text, "Revised")
  const firstPage = (await a.request("GET", "/feed?limit=1")).items
  const secondPage = (await a.request("GET", "/feed?limit=1&offset=1")).items
  assert.equal(firstPage.length, 1)
  assert.notEqual(firstPage[0].id, secondPage[0].id)
  assert.equal((await b.request("DELETE", target + "/reposts")).reposted, false)
  await a.request("DELETE", "/auth/me", { current_password: password })
  await b.request("GET", "/posts/" + first.id, undefined, 404)
  await b.request("GET", "/comments/" + root.id + "/replies", undefined, 404)
  assert.equal((await b.request("GET", "/me/saved")).items.length, 0)
  assert.equal((await b.request("GET", "/posts/" + second.id)).author.display_name, "Bob")
  await b.request("DELETE", "/posts/" + second.id, undefined, 204)
})

test("uploads reject fake images and keep artist drafts and attachments private", async () => {
  const a = browser(),
    b = browser()
  const { user } = await a.register("Artist")
  await b.register("Visitor")
  const form = (bytes: Uint8Array) => {
    const payload = new FormData()
    payload.set("file", new Blob([new Uint8Array(bytes)], { type: "image/png" }), "../../photo.png")
    return payload
  }
  await a.request("POST", "/uploads", form(Buffer.from("bogus")), 422)
  await a.request("POST", "/uploads", form(new Uint8Array(5242881)), 413)
  const png = await sharp({ create: { width: 10, height: 8, channels: 3, background: "red" } })
    .png()
    .toBuffer()
  const uploaded = await a.request("POST", "/uploads", form(png), 201)
  assert.match(uploaded.url, /^\/api\/v1\/uploads\/[\da-f-]+$/)
  const path = "/uploads/" + uploaded.id
  await a.request("GET", path)
  await b.request("GET", path, undefined, 404)
  await b.request("POST", "/posts", { text: "Stolen", image_url: uploaded.url }, 422)
  const data = { title: "Hero", image_url: uploaded.url }
  await a.request("POST", "/me/artworks", data, 403)
  await a.request("POST", "/auth/artist/activate")
  const art = await a.request("POST", "/me/artworks", data, 201)
  assert.equal(art.status, "draft")
  await b.request("GET", "/artworks/" + art.id, undefined, 404)
  await b.request("GET", path, undefined, 404)
  await b.request("POST", "/content/artwork/" + art.id + "/likes", undefined, 404)
  await a.request("PATCH", "/me/artworks/" + art.id, { status: "published" })
  const profile = await b.request("GET", "/artists/" + user.id)
  assert.equal(profile.artworks[0].id, art.id)
  assert.equal(profile.artist.email, undefined)
  assert.ok((await b.request("GET", path)).byteLength)
  await b.request("POST", "/content/artwork/" + art.id + "/likes", undefined, 201)
  await b.request("POST", "/content/artwork/" + art.id + "/reposts", undefined, 201)
  const dashboard = await a.request("GET", "/me/artist/dashboard")
  assert.equal(dashboard.profile_views, 1)
  assert.equal(dashboard.artworks[0].like_count, 1)
  await a.request("PATCH", "/me/artworks/" + art.id, { status: "draft" })
  await b.request("GET", path, undefined, 404)
  assert.equal((await b.request("GET", "/me/feed")).items.length, 0)
  await a.request("DELETE", "/auth/me", { current_password: password })
  await b.request("GET", path, undefined, 404)
  await b.request("GET", "/artists/" + user.id, undefined, 404)
})

test("watchlist and editable ratings preserve IDs, exclude spoilers, and invalidate summaries", async () => {
  const a = browser()
  await a.register("Fan")
  const catalog = await a.request("GET", "/shows")
  const show = catalog.results[0].show
  assert.ok(show?.id)
  const watch = "/me/watchlist/" + show.id
  await a.request("POST", watch, undefined, 201)
  await a.request("POST", watch, undefined, 201)
  assert.equal((await a.request("GET", "/me/watchlist")).items.length, 1)
  assert.equal((await a.request("GET", watch)).saved, true)
  await a.request("DELETE", watch, undefined, 204)
  assert.equal((await a.request("GET", watch)).saved, false)
  const path = "/shows/" + show.id + "/review"
  await a.request("PUT", path, { rating: 2.5 }, 422)
  const original = await a.request("PUT", path, { rating: 8, comment: "A favorite." })
  const before = await a.request("GET", path + "s")
  assert.equal(
    before.reviews.find((row: { id: string }) => row.id === original.id)?.author.display_name,
    "Fan",
  )
  const updated = await a.request("PUT", path, { rating: 10, comment: "The twist", contains_spoilers: true })
  assert.equal(updated.id, original.id)
  const after = await a.request("GET", path + "s")
  assert.equal(after.rating_count, before.rating_count)
  assert.notEqual(after.fingerprint, before.fingerprint)
  assert.equal(after.viewer_review.comment, "The twist")
  const publicReviews = await browser().request("GET", path + "s")
  assert.equal(publicReviews.viewer_review, null)
  assert.ok(!JSON.stringify(publicReviews).includes("The twist"))
  await a.request("DELETE", "/auth/me", { current_password: password })
  assert.equal((await a.request("GET", path + "s")).rating_count, after.rating_count - 1)
})

test("liked posts and reposts are private, paginated by visible originals and reversible", async () => {
  const owner = browser(),
    viewer = browser(),
    stranger = browser()
  const { user: artist } = await owner.register("Curator", "artist")
  const { user: fan } = await viewer.register("Collector")
  await stranger.register("Another fan")
  const guest = browser()
  await guest.request("POST", "/sessions")
  for (const name of ["liked", "feed"]) {
    await guest.request("GET", "/me/" + name, undefined, 401)
    await viewer.request("GET", "/me/" + name + "?limit=0", undefined, 422)
  }
  const image_url = "https://example.test/planet.png"
  const first = await owner.request("POST", "/posts", { image_url }, 201)
  await owner.request("PATCH", "/posts/" + first.id, { image_url: null }, 422)
  await owner.request("POST", "/posts", { video_url: "https://example.test/clip.mp4" }, 422)
  await owner.request("POST", "/posts", { image_url, video_url: "/api/v1/uploads/" + randomUUID() }, 422)
  await owner.request("POST", "/posts", {}, 422)
  const show_id = (await owner.request("GET", "/shows")).results[0].show.id
  const rated = await owner.request("PUT", "/shows/" + show_id + "/review", {
    rating: 9,
    comment: "A classic",
    language: "en",
  })
  const work = await owner.request(
    "POST",
    "/me/artworks",
    { title: "Poster", image_url, status: "published" },
    201,
  )
  for (const [type, id] of [
    ["post", first.id],
    ["review", rated.id],
    ["artwork", work.id],
  ]) {
    for (const action of ["likes", "reposts"]) {
      await viewer.request("POST", "/content/" + type + "/" + id + "/" + action, undefined, 201)
    }
  }
  const comment = await owner.request(
    "POST",
    "/content/post/" + first.id + "/comments",
    { text: "Secret passage" },
    201,
  )
  await viewer.request("POST", "/content/comment/" + comment.id + "/likes", undefined, 201)
  assert.equal((await viewer.request("GET", "/me/liked")).items.length, 3)
  await stranger.request("PATCH", "/me/artworks/" + work.id, { status: "draft" }, 403)
  await owner.request("PATCH", "/me/artworks/" + work.id, { status: "draft" })
  assert.equal((await owner.request("GET", "/me/artworks?status=draft")).items[0].id, work.id)
  assert.equal((await owner.request("GET", "/me/artworks?status=published")).items.length, 0)
  for (const path of ["/me/liked", "/me/feed"]) {
    const list = await viewer.request("GET", path + "?limit=1")
    assert.equal(list.items.length, 1)
    assert.equal(list.items[0].original.id, rated.id)
    assert.equal(list.items[0].original.author.id, artist.id)
    assert.equal(list.items[0].original.shows[0].id, show_id)
    assert.equal(list.items[0].original.liked, true)
    assert.equal(list.items[0].original.reposted, true)
    assert.ok(!JSON.stringify(list).includes(artist.email))
    if (path === "/me/feed") assert.equal(list.items[0].reposted_by.id, fan.id)
    else assert.equal(list.items[0].type, "like")
    const older = await viewer.request("GET", path + "?limit=1&offset=1")
    assert.equal(older.items[0].original.id, first.id)
    assert.equal(older.items[0].original.image_url, image_url)
    assert.deepEqual((await viewer.request("GET", path + "?limit=1&offset=2")).items, [])
    assert.deepEqual((await stranger.request("GET", path + "?user_id=" + fan.id)).items, [])
  }
  await owner.request("PATCH", "/me/artworks/" + work.id, { status: "published" })
  assert.equal((await viewer.request("GET", "/me/liked")).items[0].original.id, work.id)
  await owner.request("DELETE", "/me/artworks/" + work.id, undefined, 204)
  await owner.request("DELETE", "/posts/" + first.id, undefined, 204)
  await viewer.request("DELETE", "/content/review/" + rated.id + "/likes")
  assert.equal((await viewer.request("GET", "/me/liked")).items.length, 0)
  assert.equal((await viewer.request("GET", "/me/feed")).items[0].original.liked, false)
  await viewer.request("DELETE", "/content/review/" + rated.id + "/reposts")
  assert.equal((await viewer.request("GET", "/me/feed")).items.length, 0)
  await owner.request("DELETE", "/auth/me", { current_password: password })
})

test("comment pages put new conversations first and keep replies in order", async () => {
  const member = browser()
  await member.register("A fan")
  const post = await member.request("POST", "/posts", { text: "Rewatch picks" }, 201)
  const path = "/content/post/" + post.id + "/comments"
  const first = await member.request("POST", path, { text: "First" }, 201)
  const latest = await member.request("POST", path, { text: "Second" }, 201)
  await member.request("POST", "/comments/" + latest.id + "/replies", { text: "Reply" }, 201)
  const page = await member.request("GET", path + "?limit=1")
  assert.equal(page.items[0].id, latest.id)
  assert.equal(page.items[0].replies[0].text, "Reply")
  assert.equal((await member.request("GET", path + "?limit=1&offset=1")).items[0].id, first.id)
})
