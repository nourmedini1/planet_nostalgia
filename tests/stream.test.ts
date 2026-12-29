import test from "node:test"
import assert from "node:assert/strict"
import { recoverStream, safeURL } from "../app/agent/stream"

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
