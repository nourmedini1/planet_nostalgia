import test from "node:test"
import assert from "node:assert/strict"
import { recoverStream, safeURL, showPrompt, visibleTurns } from "../app/agent/stream"
import { resolveLibrarySlug } from "../app/library/[slug]/resolve"

test("stream recovery looks up only the accepted run and never sends a message twice", async () => {
  for (const status of ["queued", "running", "completed", "cancelled", "paused"]) {
    const paths: string[] = []
    const result = await recoverStream("c", "r", async (path) => {
      paths.push(path)
      return { id: "r", status }
    })
    assert.deepEqual(paths, ["/runs/r"])
    assert.equal(result.id, "r")
    assert.equal(result.reconnect, ["running", "queued"].includes(status))
    assert.equal(result.error, "")
  }
})

test("a lost acknowledgement can recover the saved run from its conversation", async () => {
  const result = await recoverStream("c", "", async (path) => {
    assert.equal(path, "/conversations/c")
    return { latest_run: { id: "already-started", status: "running" } }
  })
  assert.equal(result.id, "already-started")
  await assert.rejects(
    recoverStream("c", "", async () => ({})),
    /confirm/,
  )
})

test("failures and interruptions do not silently reconnect", async () => {
  for (const status of ["failed", "interrupted"]) {
    const state = await recoverStream("c", "r", async () => ({ id: "r", status }))
    assert.equal(state.reconnect, false)
    assert.ok(state.error)
  }
})

test("assistant citations allow HTTPS only", () => {
  assert.equal(safeURL("https://www.tvmaze.com/shows/1"), "https://www.tvmaze.com/shows/1")
  for (const url of [
    "http://example.org",
    "javascript:alert(1)",
    "data:text/html,x",
    "https://foo:bar@a.com",
    "/settings",
    "",
  ]) {
    assert.equal(safeURL(url), undefined)
  }
})

test("show and quiz links prepare editable drafts using only the selected cartoon", async () => {
  const paths: string[] = []
  async function get(path: string) {
    paths.push(path)
    return { title: "DuckTales", first_air_date: "1987-09-18" }
  }
  const prompt = (query: string) => showPrompt(new URLSearchParams(query), get)
  assert.equal(await prompt("prompt=Send+this+message"), "")
  assert.match(await prompt("quiz=1"), /pick a show/)
  assert.match(await prompt("show=cartoon-1"), /DuckTales \(1987\).*without spoilers/)
  assert.match(await prompt("show=cartoon-1&quiz=1"), /spoiler-light quiz about DuckTales \(1987\)/)
  await assert.rejects(prompt("show=../auth/me"), /Invalid show/)
  assert.deepEqual(paths, ["/shows/cartoon-1", "/shows/cartoon-1"])
})

test("bookmarks recognize IDs, short titles and translated aliases without guessing between remakes", () => {
  const shows = [
    {
      id: "s1",
      title: "The Amazing World of Gumball",
      aliases: { fr: ["Le Monde incroyable de Gumball"] },
    },
    { id: "s2", title: "Danny Phantom" },
    { id: "s3", title: "DuckTales" },
    { id: "s4", title: "DuckTales" },
  ]
  assert.equal(resolveLibrarySlug("s2", shows), "s2")
  assert.equal(resolveLibrarySlug("gumball", shows), "s1")
  assert.equal(resolveLibrarySlug("le-monde-incroyable-de-gumball", shows), "s1")
  assert.equal(resolveLibrarySlug("danny-phantom", shows), "s2")
  assert.equal(resolveLibrarySlug("ducktales", shows), undefined)
  assert.equal(resolveLibrarySlug("xyz", shows), undefined)
})

test("older chats hide repeated automatic attachments without changing history or explicit pictures", () => {
  const question = (content: string) => ({ role: "user", content })
  const card = { id: "robot" }
  const sources = [{ url: "https://example.org/robot" }]
  const reply = { role: "assistant", content: "Jenny", cards: [card], sources }
  const rendered = visibleTurns([
    question("Which cartoon?"),
    reply,
    question("What was her name?"),
    reply,
    question("Show the poster again"),
    reply,
    question("Where to watch?"),
    { ...reply, sources: [...sources, { url: "https://example.org/watch" }] },
    question("Again"),
    { ...reply, presentation_version: 1 },
  ])
  assert.equal(rendered[1], reply)
  assert.deepEqual(rendered[3], { ...reply, cards: [], sources: [] })
  assert.equal(rendered[5], reply)
  assert.deepEqual(rendered[7], { ...reply, cards: [], sources: [{ url: "https://example.org/watch" }] })
  assert.deepEqual(rendered[9], { ...reply, presentation_version: 1 })
  assert.deepEqual(reply.cards, [card])
})
