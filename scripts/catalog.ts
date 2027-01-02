import "dotenv/config"
import { closeDb, db } from "../lib/db"
import { characters, importShow, projection } from "../lib/catalog/records"
import { normalize } from "../lib/catalog/search"
import { searchProvider, type Provider } from "../lib/catalog/providers"
import seeds from "../lib/catalog/seed_titles.json"
import { catalog, indexMemory, indexShow } from "../lib/vectors"

async function main() {
  const args = process.argv.slice(2)
  const limit = args.includes("--limit") ? Number(args[args.indexOf("--limit") + 1]) : 100000
  if (!Number.isSafeInteger(limit) || limit < 1) throw Error("Use a positive integer for --limit.")
  const store = await db()
  if (args[0] === "memory") {
    if (!process.env.OPENROUTER_API_KEY) throw Error("OPENROUTER_API_KEY is required for memory.")
    let count = 0
    for await (const row of store
      .collection("episodic_memory")
      .find({ "payload.user_id": { $type: "string" }, text: { $type: "string" } })
      .sort({ id: 1 })
      .limit(limit)) {
      await indexMemory(row)
      count++
    }
    console.log("Indexed", count, "memory records.")
    return
  }
  async function reindex(images: boolean, missingOnly: boolean) {
    if (!process.env.OPENROUTER_API_KEY) throw Error("OPENROUTER_API_KEY is required for reindex.")
    for await (const show of store
      .collection("shows")
      .find({}, { projection })
      .sort({ id: 1 })
      .limit(limit)) {
      const key = ["indexed", catalog, images ? "images" : "text", show.id].join(":")
      const revision = show.revision || 1
      if (missingOnly && (await store.collection("checkpoints").findOne({ key, revision }))) continue
      await indexShow(show, await characters(show.id), undefined, images)
      await store.collection("checkpoints").updateOne({ key }, { $set: { revision } }, { upsert: true })
      console.log("Indexed", show.title)
    }
  }
  if (args[0] === "reindex") {
    return reindex(args.includes("--images"), false)
  }
  if (args[0] === "import" && ["tvmaze", "tmdb", "jikan"].includes(args[1]) && /^\d+$/.test(args[2])) {
    const show = await importShow(args[1] as Provider, args[2])
    console.log("Imported", show.id, show.title)
    return
  }
  if (args[0] !== "seed")
    throw Error("Use seed [--limit N], import PROVIDER ID, memory or reindex [--images] [--limit N].")
  const provider = process.env.TMDB_READ_TOKEN ? "tmdb" : "tvmaze"
  const freshOnly = args.includes("--if-missing")
  let imported = 0,
    skipped = 0
  for (const { query, year } of seeds.slice(0, limit)) {
    const key = "seed:" + provider + ":" + query
    if (freshOnly) {
      const row = await store.collection("checkpoints").findOne({ key, status: "imported" })
      if (
        row?.show_id &&
        (await store.collection("shows").findOne({ id: row.show_id }, { projection: { _id: 1 } }))
      ) {
        skipped++
        continue
      }
    }
    let status = "needs_review",
      show_id
    try {
      const results = await searchProvider(provider, query)
      const exact = results.filter(
        (row) =>
          normalize(row.name) === normalize(query) &&
          (!year || (row.first_air_date || row.premiered || "").startsWith(String(year))),
      )
      if (exact.length === 1) {
        show_id = (await importShow(provider, String(exact[0].id), undefined, false)).id
        status = "imported"
        imported++
      }
    } catch {
      status = "failed"
      process.exitCode = 1
    }
    await store
      .collection("checkpoints")
      .updateOne(
        { key },
        { $set: { status, query, year, show_id, at: new Date().toISOString() } },
        { upsert: true },
      )
    console.log(query, status)
  }
  console.log(imported, "of", Math.min(seeds.length, limit), "titles imported,", skipped, "already present.")
  if (freshOnly && ["text", "images"].includes(process.env.INDEX_CATALOG || "")) {
    await reindex(process.env.INDEX_CATALOG === "images", true)
  }
}
main()
  .catch((e) => {
    console.error(
      e.name === "Error" ? e.message : "Catalog operation failed. Check database and provider configuration.",
    )
    process.exitCode = 1
  })
  .finally(closeDb)
