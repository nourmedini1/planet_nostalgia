import "dotenv/config"
import { mkdir, writeFile } from "node:fs/promises"
import { db, closeDb } from "../lib/db"
import { embed, semanticSearch } from "../lib/vectors"
import { normalize, searchCatalog } from "../lib/catalog/search"
import cases from "../tests/data/multilingual.json"
import scenes from "../tests/data/scenes.json"

async function retrieval() {
  const store = await db()
  const portrait = await store.collection("characters").findOne({ "images.kind": "character" })
  const url = portrait?.images.find((i: { kind: string }) => i.kind === "character")?.url
  if (url) {
    const vector = await embed(url, undefined, true)
    console.log("Live image", vector.length, "dimensions")
  }
  const title = await semanticSearch("A yellow sponge who cooks burgers", 3)
  console.log("Live text and Qdrant", title.length, "matches")
  const rows = []
  const all = await store.collection("shows").distinct("title")
  for (const [expected, queries] of cases as [string, string[]][]) {
    for (const [i, q] of queries.entries()) {
      const start = Date.now()
      const result = await searchCatalog(q, {}, 3, 0, undefined, { description: q })
      const titles = result.results.map((r) => r.show.title as string)
      const passed = titles.some((t) => normalize(t) === normalize(expected))
      const row = {
        expected,
        language: ["en", "fr", "ar"][i],
        titles,
        passed,
        answerable: all.some((t) => normalize(t) === normalize(expected)),
        retrieval: result.retrieval,
        ms: Date.now() - start,
      }
      rows.push(row)
      console.log(row.language, expected, passed, row.retrieval)
    }
  }
  return rows
}

async function evaluateScene(item: (typeof scenes)[number]) {
  const root = (process.env.TEST_URL || "http://localhost:3000") + "/api/v1"
  const response = await fetch(root + "/sessions", { method: "POST" })
  const cookie = response.headers.get("set-cookie")?.split(";")[0] || ""
  async function call(path: string, data?: unknown) {
    const response = await fetch(root + path, {
      method: data ? "POST" : "GET",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify(data),
    })
    if (!response.ok) throw Error(path + " HTTP " + response.status)
    return response.json()
  }
  const start = Date.now()
  const chat = await call("/conversations", { title: "Evaluation" })
  const run = await call("/conversations/" + chat.id + "/messages", { text: item.text })
  const events = await fetch(root + "/runs/" + run.id + "/events", {
    headers: { cookie },
    signal: AbortSignal.timeout(195000),
  })
  await events.text()
  const history = await call("/conversations/" + chat.id)
  const msg = history.messages.findLast((x: { role: string }) => x.role === "assistant")
  const expected = item.expected
  const cards = msg?.cards || []
  const matched = cards.find(
    (c: any) =>
      normalize(c.title) === normalize(expected) ||
      Object.entries(item.ids || {}).some(([k, id]) => id && c.external_ids?.[k] === id),
  )
  const question = /[?؟]/.test(msg?.content || "")
  const options = msg?.options ?? []
  const episode = msg?.sources?.find((s: { url: string }) => /\/episodes?\//.test(s.url))?.url
  const suitable = expected
    ? cards.length === 1 && !!matched?.images?.some((i: any) => i.kind === "poster") && !!episode
    : question &&
      cards.length === 0 &&
      options.length >= 2 &&
      options.length <= 5 &&
      new Set(options).size === options.length
  const internal =
    /\b(?:database|imported|importing|local catalog|seed catalog|base de données)\b|قاعدة البيانات/i.test(
      msg?.content || "",
    )
  return {
    id: item.id,
    status: history.latest_run?.status,
    passed: history.latest_run?.status === "completed" && !!msg && !internal && suitable,
    episode,
    options,
    titles: cards.map((c: any) => c.title),
    poster: !!matched?.images?.find((i: any) => i.kind === "poster"),
    question,
    internal,
    answer: msg?.content,
    ms: Date.now() - start,
  }
}
async function main() {
  await mkdir("reports", { recursive: true })
  const sceneMode = process.argv.includes("--scenes")
  const rows = sceneMode ? [] : await retrieval()
  if (sceneMode) {
    const ids = process.argv.slice(3)
    const queue = scenes.filter((t) => !ids.length || ids.includes(t.id))
    if (!queue.length) throw Error("No matching scene cases.")
    async function worker() {
      while (queue.length) {
        const next = queue.shift()!
        const res = await evaluateScene(next).catch((e) => ({ id: next.id, error: e.name, passed: false }))
        rows.push(res as any)
        console.log(next.id, res.passed, JSON.stringify(res).slice(0, 170))
      }
    }
    await Promise.all([worker(), worker()])
  }
  await writeFile("reports/" + (sceneMode ? "scenes" : "retrieval") + ".json", JSON.stringify(rows, null, 2))
  console.log(rows.filter((r) => r.passed).length, "/", rows.length)
  if (rows.some((r) => !r.passed)) process.exitCode = 1
}
main()
  .catch((e) => {
    console.error(e.name, e.message?.slice(0, 100))
    process.exitCode = 1
  })
  .finally(closeDb)
