import { createHash } from "node:crypto"
import { z } from "zod"
import { account } from "../auth"
import { db } from "../db"
import { body, fail, json } from "../http"
import { contentCard, fields, now, publicAuthor, record } from "./shared"

const review = z.strictObject({
  rating: z.number().int().min(1).max(10),
  comment: z.string().trim().max(4000).default(""),
  language: z.enum(["en", "fr", "ar"]).default("en"),
  contains_spoilers: z.boolean().default(false),
})

async function requireShow(id: string) {
  const show = await (
    await db()
  )
    .collection("shows")
    .findOne({ id }, { projection: { community_revision: 1 } })
  if (!show) fail(404, "Show not found.")
  return show
}

// Numeric statistics include all non-test ratings. Only the text sample is bounded.
export async function reviewEvidence(show_id: string, allowSpoilers = false) {
  const show = await requireShow(show_id)
  const rows = (await db()).collection("reviews")
  const match = { show_id, is_test: false }
  const histogram = await rows
    .aggregate<{ _id: number; count: number }>([
      { $match: match },
      { $group: { _id: "$rating", count: { $sum: 1 } } },
    ])
    .toArray()
  const distribution = Object.fromEntries(histogram.map((row) => [row._id, row.count]))
  const rating_count = histogram.reduce((sum, row) => sum + row.count, 0)
  const sum = histogram.reduce((sum, row) => sum + row.count * row._id, 0)
  const sample = { ...match, comment: { $ne: "" }, ...(!allowSpoilers && { contains_spoilers: false }) }
  const [recent, low, high] = await Promise.all([
    rows.find(sample, fields).sort({ updated_at: -1 }).limit(40).toArray(),
    rows.find(sample, fields).sort({ rating: 1, updated_at: -1 }).limit(20).toArray(),
    rows.find(sample, fields).sort({ rating: -1, updated_at: -1 }).limit(20).toArray(),
  ])
  const distinct = new Map([...recent, ...low, ...high].map((row) => [row.id, row]))
  const reviews = await Promise.all(
    [...distinct.values()].map(async (row) => ({
      id: row.id as string,
      rating: row.rating as number,
      comment: row.comment as string,
      show_id,
      language: row.language as string,
      updated_at: row.updated_at as string,
      contains_spoilers: row.contains_spoilers as boolean,
      author: await publicAuthor(row.user_id),
    })),
  )
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([distribution, reviews, show.community_revision, allowSpoilers]))
    .digest("hex")
  return {
    show_id,
    rating_count,
    distribution,
    average: rating_count ? Number((sum / rating_count).toFixed(2)) : null,
    sample_count: reviews.length,
    sample_method: "Recent, low-rated and high-rated comments, not a random sample.",
    can_claim_consensus: rating_count >= 5,
    includes_test_reviews: false,
    reviews,
    fingerprint,
  }
}

export async function reviewRoutes(req: Request, path: string[], viewer?: string) {
  const [, show_id, action] = path
  if (req.method === "GET" && action === "reviews") {
    const result = await reviewEvidence(show_id, new URL(req.url).searchParams.get("spoilers") === "true")
    const reviews = await Promise.all(
      result.reviews.map((row) => contentCard("review", { ...row, user_id: row.author.id }, viewer)),
    )
    const viewer_review = viewer
      ? await (
          await db()
        )
          .collection("reviews")
          .findOne(
            { show_id, user_id: viewer, is_test: false },
            { projection: { _id: 0, rating: 1, comment: 1, language: 1, contains_spoilers: 1 } },
          )
      : null
    return json({ ...result, reviews, viewer_review })
  }
  if (req.method === "PUT" && action === "review") {
    const { id: user_id } = await account(req)
    const data = review.parse(await body(req))
    await requireShow(show_id)
    const store = await db()
    const item = await store
      .collection("reviews")
      .findOneAndUpdate(
        { show_id, user_id },
        { $set: { ...data, is_test: false, updated_at: now() }, $setOnInsert: record() },
        { upsert: true, returnDocument: "after", ...fields },
      )
    await store.collection("shows").updateOne({ id: show_id }, { $inc: { community_revision: 1 } })
    return json(await contentCard("review", item!, user_id))
  }
}
