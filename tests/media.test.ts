import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { test } from "node:test"

// One silent, black 32x32 frame. Generated and decoded with GStreamer so the
// suite exercises an actual H.264 file without requiring codecs at test time.
const mp4 = Buffer.from(
  `AAAAIGZ0eXBtcDQyAAAAAG1wNDJtcDQxaXNvbWlzbzIAAAA1bWRhdAAAAAxnQtALjGiUgHhEI1AAAAAEaM48gAAAABFluAAECf//
+HooAAgn+TqSvAAAA0dtb292AAAAbG12aGQAAAAA5102euddNnoAAAyAAAAMgAABAAABAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAA
AAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAAAClnRyYWsAAABcdGtoZAAAAAfnXTZ6
5102egAAAAEAAAAAAAAMgAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAEAAAAAAIAAAACAA
AAAAACRlZHRzAAAAHGVsc3QAAAAAAAAAAQAADIAAAAAAAAEAAAAAAdFtZGlhAAAAIG1kaGQAAAAA5102euddNnoAAABkAAAAZFXE
AAAAAAAtaGRscgAAAAAAAAAAdmlkZQAAAAAAAAAAAAAAAFZpZGVvSGFuZGxlcgAAAAF8bWluZgAAABR2bWhkAAAAAQAAAAAAAAAA
AAAAJGRpbmYAAAAcZHJlZgAAAAAAAAABAAAADHVybCAAAAABAAABPHN0YmwAAADAc3RzZAAAAAAAAAABAAAAsGF2YzEAAAAAAAAA
AQAAAAAAAAAAAAAAAAAAAAAAIAAgAEgAAABIAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAY//8AAAAj
YXZjQwFC0Av/4QAMZ0LQC4xolIB4RCNQAQAEaM48gAAAABRidHJ0AAAAAAAAAAAAAAFoAAAAE2NvbHJuY2x4AAYABgAGAAAAABBw
YXNwAAAAAQAAAAEAAAAYc3R0cwAAAAAAAAABAAAAAQAAAGQAAAAUc3RzcwAAAAAAAAABAAAAAQAAABxzdHNjAAAAAAAAAAEAAAAB
AAAAAQAAAAEAAAAYc3RzegAAAAAAAAAAAAAAAQAAAC0AAAAUc3RjbwAAAAAAAAABAAAAKAAAAD11ZHRhAAAANW1ldGEAAAAAAAAA
IWhkbHIAAAAAbWhscm1kaXIAAAAAAAAAAAAAAAAAAAAACGlsc3QAAAA9dWR0YQAAADVtZXRhAAAAAAAAACFoZGxyAAAAAG1obHJt
ZGlyAAAAAAAAAAAAAAAAAAAAAAhpbHN0`,
  "base64",
)

const password = "MediaTest1" + randomUUID()
const root = process.env.TEST_URL + "/api/v1"
async function request(cookie: string, method: string, path: string, input: unknown, status: number) {
  const form = input instanceof FormData
  const response = await fetch(root + path, {
    method,
    headers: form ? { cookie } : { cookie, "content-type": "application/json" },
    body: form ? input : JSON.stringify(input),
  })
  assert.equal(response.status, status, method + " " + path + " returned " + response.status)
  return response
}

async function register() {
  const response = await request(
    "",
    "POST",
    "/auth/register",
    {
      display_name: "Video artist",
      email: randomUUID() + "@example.test",
      role: "artist",
      password,
    },
    201,
  )
  return response.headers.get("set-cookie")!.split(";")[0]
}

function upload(cookie: string, bytes: Uint8Array, status: number, type = "video/mp4") {
  const form = new FormData()
  form.set("file", new Blob([new Uint8Array(bytes)], { type }), "../../clip.mp4")
  return request(cookie, "POST", "/uploads", form, status)
}

test("MP4 uploads reject invalid containers, unsupported tracks, wrong types and oversized videos", async () => {
  const owner = await register()
  await upload("", mp4, 401)
  await upload(owner, Buffer.from("ftypisom moov vide avc1 avcC mdat"), 422)
  await upload(owner, mp4.subarray(0, -1), 422)
  await upload(owner, mp4, 422, "image/png")
  for (const [from, to] of [
    ["avc1", "hvc1"],
    ["vide", "soun"],
    ["avcC", "free"],
  ]) {
    const invalid = Buffer.from(mp4)
    invalid.write(to, invalid.indexOf(from), "ascii")
    await upload(owner, invalid, 422)
  }
  await upload(owner, new Uint8Array(15 * 1024 * 1024 + 1), 413)
  await request(owner, "DELETE", "/auth/me", { current_password: password }, 200)
})

test("MP4 posts control access, support seeking and remove the file on account deletion", async () => {
  const owner = await register()
  const other = await register()
  const { id, url, type } = await (await upload(owner, mp4, 201)).json()
  assert.equal(type, "video/mp4")
  assert.match(id, /^[\da-f-]{36}$/)
  assert.equal(url, "/api/v1/uploads/" + id)
  const file = join(process.env.UPLOAD_DIR!, id + ".mp4")
  assert.deepEqual(await readFile(file), mp4)
  const get = (cookie = "", range = "") =>
    fetch(process.env.TEST_URL + url, { headers: { cookie, ...(range && { range }) } })
  assert.equal((await get()).status, 404)
  assert.equal((await get(other, "bytes=0-5")).status, 404)
  const preview = await get(owner)
  assert.equal(preview.status, 200)
  assert.equal(preview.headers.get("content-type"), "video/mp4")
  assert.equal(preview.headers.get("accept-ranges"), "bytes")
  assert.match(preview.headers.get("cache-control")!, /no-store/)
  assert.deepEqual(Buffer.from(await preview.arrayBuffer()), mp4)
  await request(owner, "PATCH", "/auth/profile", { avatar_url: url }, 422)
  await request(owner, "POST", "/me/artworks", { title: "Movie", image_url: url }, 422)
  await request(owner, "POST", "/posts", { image_url: url }, 422)
  await request(other, "POST", "/posts", { video_url: url }, 422)
  const post = await (await request(owner, "POST", "/posts", { video_url: url }, 201)).json()
  assert.equal(post.video_url, url)
  const path = "/posts/" + post.id
  await request(owner, "PATCH", path, { image_url: "https://example.test/cover.png" }, 422)
  await request(other, "POST", "/posts", { video_url: url }, 422)
  assert.equal((await get()).status, 200)
  const last = mp4.length - 1
  for (const [range, start, end] of [
    ["bytes=5-22", 5, 22],
    ["bytes=25-", 25, last],
    ["bytes=-8", last - 7, last],
    ["bytes=20-9999", 20, last],
  ] as const) {
    const part = await get("", range)
    assert.equal(part.status, 206)
    assert.equal(part.headers.get("content-range"), `bytes ${start}-${end}/${mp4.length}`)
    assert.equal(part.headers.get("content-length"), String(end - start + 1))
    assert.deepEqual(Buffer.from(await part.arrayBuffer()), mp4.subarray(start, end + 1))
  }
  for (const range of ["bytes=5-3", "bytes=-0", "bytes=0-3,6-8", "bytes=" + mp4.length + "-"]) {
    const invalid = await get(other, range)
    assert.equal(invalid.status, 416)
    assert.equal(invalid.headers.get("content-range"), "bytes */" + mp4.length)
    assert.equal((await invalid.arrayBuffer()).byteLength, 0)
  }
  await request(owner, "PATCH", path, { text: "Updated post", video_url: null }, 200)
  assert.equal((await get()).status, 404)
  await request(owner, "PATCH", path, { video_url: url }, 200)
  assert.equal((await get(other)).status, 200)
  await request(owner, "DELETE", path, undefined, 204)
  assert.equal((await get(other)).status, 404)
  assert.equal((await get(owner)).status, 200)
  await request(owner, "DELETE", "/auth/me", { current_password: password }, 200)
  assert.equal((await get(owner)).status, 404)
  await assert.rejects(readFile(file), { code: "ENOENT" })
  await request(other, "DELETE", "/auth/me", { current_password: password }, 200)
})
