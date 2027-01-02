import { MongoClient, type Db } from "mongodb"

const cache = globalThis as typeof globalThis & { pnMongo?: Promise<Db> }

async function connect() {
  const env = process.env
  const uri =
    env.MONGO_URI ||
    "mongodb://" +
      (env.MONGO_USER
        ? encodeURIComponent(env.MONGO_USER) + ":" + encodeURIComponent(env.MONGO_PASSWORD || "") + "@"
        : "") +
      "127.0.0.1:" +
      (env.MONGO_PORT || "27027") +
      "/?authSource=admin"
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 })
  try {
    await client.connect()
    const store = client.db(env.MONGO_DB || "planet_nostalgia")
    await ensureIndexes(store)
    return store
  } catch (error) {
    await client.close()
    throw error
  }
}

export function db(): Promise<Db> {
  return (cache.pnMongo ??= connect().catch((e) => {
    delete cache.pnMongo
    throw e
  }))
}
export async function closeDb() {
  const store = await cache.pnMongo
  delete cache.pnMongo
  await store?.client.close()
}

async function ensureIndexes(d: Db) {
  const unique = { unique: true }
  const ids = [
    "shows",
    "characters",
    "episodes",
    "users",
    "posts",
    "artworks",
    "comments",
    "likes",
    "reposts",
    "watchlist",
    "uploads",
    "conversations",
    "runs",
    "quiz_sessions",
    "activities",
    "episodic_memory",
    "flow_memory",
    "persona_matches",
  ]
  await Promise.all(ids.map((name) => d.collection(name).createIndex({ id: 1 }, unique)))
  const targets = { user_id: 1, target_type: 1, target_id: 1 } as const
  await Promise.all([
    ...["source_links", "cache", "checkpoints"].map((name) =>
      d.collection(name).createIndex({ key: 1 }, unique),
    ),
    ...["characters", "episodes"].map((name) => d.collection(name).createIndex({ show_id: 1 })),
    ...["quiz_sessions", "runs", "activities"].map((name) =>
      d.collection(name).createIndex({ conversation_id: 1 }),
    ),
    ...["likes", "reposts", "saved_posts"].map((name) => d.collection(name).createIndex(targets, unique)),
    d.collection("sessions").createIndex({ token_hash: 1 }, unique),
    d.collection("sessions").createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 }),
    d.collection("persona_matches").createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 }),
    d.collection("users").createIndex({ email: 1 }, unique),
    d.collection("watchlist").createIndex({ user_id: 1, show_id: 1 }, unique),
    d.collection("reviews").createIndex({ show_id: 1, user_id: 1 }, unique),
    d.collection("reviews").createIndex({ id: 1 }, { unique: true, sparse: true }),
    d.collection("artworks").createIndex({ artist_id: 1, status: 1, created_at: -1 }),
    d.collection("likes").createIndex({ target_type: 1, target_id: 1 }),
    d
      .collection("comments")
      .createIndex({ target_type: 1, target_id: 1, parent_comment_id: 1, created_at: 1 }),
    ...["likes", "reposts", "saved_posts"].map((name) =>
      d.collection(name).createIndex({ user_id: 1, created_at: -1, id: -1 }),
    ),
    d.collection("posts").createIndex({ created_at: -1 }),
    d.collection("search_events").createIndex({ created_at: 1, show_ids: 1 }),
    d.collection("profile_views").createIndex({ artist_id: 1, created_at: 1 }),
    d.collection("personas").createIndex({ user_id: 1 }, unique),
    d.collection("saved_matches").createIndex({ user_id: 1 }, unique),
    d.collection("conversations").createIndex({ user_id: 1 }),
    d.collection("working_memory").createIndex({ conversation_id: 1 }, unique),
    d.collection("messages").createIndex({ conversation_id: 1, created_at: 1 }),
    d.collection("run_events").createIndex({ run_id: 1, seq: 1 }, unique),
  ])
}
