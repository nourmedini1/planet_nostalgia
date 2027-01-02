import { db } from "../db"
import { deleteUserMemory } from "../agent/cleanup"
import { removeFile } from "./uploads"

// Preserve other people's replies when a parent comment alone is removed.
export async function removeComments(ids: string[]) {
  if (!ids.length) return
  const store = await db()
  await store
    .collection("comments")
    .updateMany({ parent_comment_id: { $in: ids } }, { $set: { parent_comment_id: null } })
  await store.collection("comments").deleteMany({ id: { $in: ids } })
  await store.collection("likes").deleteMany({ target_type: "comment", target_id: { $in: ids } })
}

export async function removeInteractions(target_type: string, ids: string[]) {
  if (!ids.length) return
  const store = await db()
  const target = { target_type, target_id: { $in: ids } }
  await removeComments(await store.collection("comments").distinct("id", target))
  for (const name of ["likes", "reposts", "saved_posts"]) await store.collection(name).deleteMany(target)
}

export async function deleteAccount(user_id: string) {
  const store = await db()
  await deleteUserMemory(user_id)
  for (const [collection, type, owner] of [
    ["posts", "post", "user_id"],
    ["artworks", "artwork", "artist_id"],
    ["reviews", "review", "user_id"],
  ]) {
    const records = store.collection(collection)
    if (type === "review") {
      const shows = await records.distinct("show_id", { user_id })
      await store.collection("shows").updateMany({ id: { $in: shows } }, { $inc: { community_revision: 1 } })
      await store.collection("cache").deleteMany({ "value.reviews.author.id": user_id })
    }
    await removeInteractions(type, await records.distinct("id", { [owner]: user_id }))
    await records.deleteMany({ [owner]: user_id })
  }
  await removeComments(await store.collection("comments").distinct("id", { user_id }))
  for (const id of await store.collection("uploads").distinct("id", { user_id })) await removeFile(id)
  for (const name of [
    "uploads",
    "likes",
    "reposts",
    "saved_posts",
    "watchlist",
    "personas",
    "persona_matches",
    "saved_matches",
    "sessions",
  ]) {
    await store.collection(name).deleteMany({ user_id })
  }
  await store.collection("profile_views").deleteMany({ artist_id: user_id })
  await store.collection("users").deleteOne({ id: user_id })
}
