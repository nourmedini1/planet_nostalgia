import { createHash } from "node:crypto"
import { z } from "zod"
import { db } from "./db"
import { account } from "./auth"
import { askJSON } from "./claude"
import { json, body, fail } from "./http"

const languages = z.enum(["en", "fr", "ar"])
const persona = z.object({
  title: z.string().min(1),
  description: z.string().min(1),
  favorite_themes: z.array(z.string()).max(8),
  recommendation_style: z.string(),
})
const picks = z.object({
  recommendations: z
    .array(z.object({ show_id: z.string(), reason: z.string().min(1) }))
    .min(1)
    .max(3),
})

export async function preferences(user_id: string) {
  const store = await db()
  const [ratings, saved] = await Promise.all([
    store
      .collection("reviews")
      .find({ user_id, is_test: false })
      .sort({ updated_at: -1 })
      .limit(100)
      .toArray(),
    store.collection("watchlist").find({ user_id }).sort({ created_at: -1 }).limit(100).toArray(),
  ])
  const ids = [...new Set([...ratings, ...saved].map((r) => r.show_id))]
  const shows = await store
    .collection("shows")
    .find({ id: { $in: ids } }, { projection: { _id: 0, id: 1, title: 1, genres: 1 } })
    .toArray()
  return shows.map((s) => ({
    id: s.id,
    title: s.title,
    genres: s.genres,
    rating: ratings.find((r) => r.show_id === s.id)?.rating,
    saved: saved.some((r) => r.show_id === s.id),
  }))
}
export async function preferenceRoutes(req: Request, path: string[]) {
  const key = req.method + " " + path.join("/")
  if (!["GET me/persona", "POST me/persona/generate", "POST me/recommendations"].includes(key)) return
  const { id: user_id } = await account(req)
  const store = await db()
  const personas = store.collection("personas")
  const data = await preferences(user_id)
  const source_fingerprint = createHash("sha256").update(JSON.stringify(data)).digest("hex")
  const old = await personas.findOne({ user_id, source_fingerprint }, { projection: { _id: 0 } })
  if (req.method === "GET") return json(old || fail(404, "Generate a persona for your current watchlist."))
  if (!data.length) fail(400, "Rate or save a show first.")
  if (path[1] === "persona") {
    const language = languages.parse(new URL(req.url).searchParams.get("language") || "fr")
    if (old?.language === language) return json(old)
    const answer = persona.parse(
      await askJSON(
        "Describe the viewer's cartoon taste in the requested language using only these preferences. Return {title,description,favorite_themes:string[],recommendation_style}. Avoid personal inferences.",
        { language, preferences: data },
        req.signal,
      ),
    )
    const doc = { ...answer, language, user_id, source_fingerprint, updated_at: new Date().toISOString() }
    await personas.updateOne({ user_id }, { $set: doc }, { upsert: true })
    return json(doc)
  }
  const input = z
    .object({ request: z.string().max(500).default(""), language: languages.default("fr") })
    .parse(await body(req))
  const candidates = await store
    .collection("shows")
    .find({ id: { $nin: data.map((s) => s.id) } }, { projection: { _id: 0 } })
    .limit(200)
    .toArray()
  if (!candidates.length) fail(404, "No more series to suggest yet.")
  const result = picks.parse(
    await askJSON(
      "Pick 1–3 distinct series only from candidates. Explain each with a personal reason in the chosen language. Return {recommendations:[{show_id,reason}]}.",
      {
        ...input,
        preferences: data,
        candidates: candidates.map((s) => ({ id: s.id, title: s.title, genres: s.genres })),
      },
      req.signal,
    ),
  )
  const seen = new Set<string>()
  return json({
    recommendations: result.recommendations.map(({ show_id, reason }) => {
      const show = candidates.find((c) => c.id === show_id)
      if (!show || seen.has(show_id)) fail(502, "Unable to verify these suggestions.")
      seen.add(show_id)
      return { show, reason }
    }),
  })
}
