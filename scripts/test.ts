// Run the real API handlers over loopback without a build, live keys or the user's database.
import { config } from "dotenv"
import { randomUUID } from "node:crypto"
import { spawn } from "node:child_process"
import { createServer } from "node:http"
import { mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { once } from "node:events"

async function test() {
  config({ quiet: true })
  for (const key of ["ANTHROPIC_API_KEY", "OPENROUTER_API_KEY", "TMDB_READ_TOKEN", "SERPER_API_KEY"])
    delete process.env[key]
  const name = "pn_test_" + randomUUID().replaceAll("-", "")
  process.env.MONGO_DB = name
  process.env.VECTOR_PREFIX = name + "_"
  process.env.UPLOAD_DIR = await mkdtemp(join(tmpdir(), "planet-tests-"))
  process.env.AGENT_MODE = "catalog"
  const { db, closeDb } = await import("../lib/db")
  const { GET: handle } = await import("../app/api/v1/[...path]/route")
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url!, process.env.TEST_URL)
      const data = []
      for await (const chunk of req) data.push(chunk)
      const request = new Request(url, {
        method: req.method,
        headers: req.headers as Record<string, string>,
        body: data.length ? Buffer.concat(data) : undefined,
      })
      const result = await handle(request, {
        params: Promise.resolve({ path: url.pathname.split("/").slice(3) }),
      })
      res.writeHead(result.status, Object.fromEntries(result.headers))
      res.end(Buffer.from(await result.arrayBuffer()))
    } catch {
      res.writeHead(500)
      res.end()
    }
  })
  try {
    const store = await db()
    await store.collection("shows").insertMany(
      ["SpongeBob SquarePants", "Adventure Time"].map((title) => ({
        id: randomUUID(),
        title,
        images: [],
        genres: ["Animation"],
        descriptions: { en: title },
        sources: [],
        external_ids: {},
        aliases: {},
        languages: ["en"],
      })),
    )
    server.listen(0, "127.0.0.1")
    await once(server, "listening")
    const address = server.address()
    if (!address || typeof address === "string") throw Error("Could not bind local test port.")
    process.env.TEST_URL = "http://127.0.0.1:" + address.port
    const files = (await readdir("tests")).filter((f) => f.endsWith(".test.ts")).map((f) => "tests/" + f)
    const child = spawn(process.execPath, ["--import", "tsx", "--test", "--test-concurrency=1", ...files], {
      stdio: "inherit",
    })
    const [status] = await once(child, "exit")
    process.exitCode = status ?? 1
  } finally {
    server.close()
    const store = await db()
    if (store.databaseName === name) await store.dropDatabase()
    await closeDb()
    await rm(process.env.UPLOAD_DIR, { recursive: true, force: true })
  }
}
test().catch((e) => {
  console.error(e.name, "Could not run isolated tests. Verify MongoDB and .env.")
  process.exitCode = 1
})
