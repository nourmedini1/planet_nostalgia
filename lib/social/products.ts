import { account } from "../auth"
import { db } from "../db"
import { fail, json } from "../http"
import { commentCard } from "./interactions"
import { contentCard, counts, fields, now, page, record } from "./shared"

export async function artists(req: Request, artist_id?: string, viewer?: string) {
  const store = await db()
  const users = store.collection("users")
  const options = { projection: { _id: 0, id: 1, display_name: 1, avatar_url: 1, bio: 1, created_at: 1 } }
  const { limit, offset } = page(req)
  if (!artist_id) {
    const items = await users
      .find({ role: "artist" }, options)
      .sort({ created_at: -1, id: 1 })
      .skip(offset)
      .limit(limit)
      .toArray()
    return json({ items, limit, offset })
  }
  const artist = await users.findOne({ id: artist_id, role: "artist" }, options)
  if (!artist) fail(404, "Artist not found.")
  if (viewer !== artist_id)
    await store.collection("profile_views").insertOne({ artist_id, created_at: now() })
  const rows = await store
    .collection("artworks")
    .find({ artist_id, status: "published" }, fields)
    .sort({ created_at: -1, id: 1 })
    .skip(offset)
    .limit(limit)
    .toArray()
  return json({
    artist,
    artworks: await Promise.all(rows.map((item) => contentCard("artwork", item, viewer))),
    limit,
    offset,
  })
}

export async function dashboard(req: Request) {
  const { id: artist_id } = await account(req, true)
  const store = await db()
  const cutoff = new Date(Date.now() - 30 * 86400000).toISOString()
  const profile_views = await store
    .collection("profile_views")
    .countDocuments({ artist_id, created_at: { $gte: cutoff } })
  const works = await store
    .collection("artworks")
    .find({ artist_id, status: "published" }, fields)
    .sort({ created_at: -1 })
    .toArray()
  const artworks = await Promise.all(
    works.map(async (artwork) => {
      const target = { target_type: "artwork" as const, target_id: artwork.id }
      const [stats, recent, search_count_30d] = await Promise.all([
        counts(target),
        store.collection("comments").find(target, fields).sort({ created_at: -1 }).limit(5).toArray(),
        store
          .collection("search_events")
          .countDocuments({ show_ids: { $in: artwork.show_ids ?? [] }, created_at: { $gte: cutoff } }),
      ])
      return {
        artwork,
        like_count: stats.like_count,
        repost_count: stats.repost_count,
        comment_count: stats.comment_count,
        search_count_30d,
        recent_comments: await Promise.all(recent.map((row) => commentCard(row, artist_id))),
      }
    }),
  )
  return json({
    artist_id,
    period_days: 30,
    profile_views,
    published_artwork_count: artworks.length,
    artworks,
  })
}

export async function watchlist(req: Request, show_id?: string) {
  const { id: user_id } = await account(req)
  const store = await db()
  const rows = store.collection("watchlist")
  if (!show_id && req.method === "GET") {
    const { limit, offset } = page(req, 100, 200)
    const records = await rows
      .find({ user_id })
      .sort({ created_at: -1, id: 1 })
      .skip(offset)
      .limit(limit)
      .toArray()
    const shows = await store
      .collection("shows")
      .find({ id: { $in: records.map((row) => row.show_id) } }, fields)
      .toArray()
    const byId = new Map(shows.map((show) => [show.id, show]))
    const items = records
      .filter((row) => byId.has(row.show_id))
      .map((row) => ({ added_at: row.created_at, show: byId.get(row.show_id) }))
    return json({ items, limit, offset })
  }
  if (!show_id) return
  if (req.method === "GET") return json({ show_id, saved: Boolean(await rows.findOne({ user_id, show_id })) })
  if (req.method === "POST") {
    if (!(await store.collection("shows").findOne({ id: show_id }))) fail(404, "Show not found.")
    const item = await rows.findOneAndUpdate(
      { user_id, show_id },
      { $setOnInsert: record() },
      { upsert: true, returnDocument: "after" },
    )
    return json({ show_id, saved: true, added_at: item!.created_at }, 201)
  }
  if (req.method === "DELETE") {
    await rows.deleteOne({ user_id, show_id })
    return json(null, 204)
  }
}
