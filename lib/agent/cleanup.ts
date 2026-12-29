import { db } from "../db"
import { handles, locked } from "./locks"

export async function deleteUserMemory(userId: string) {
  const store = await db()
  const chats = await store.collection("conversations").distinct("id", { user_id: userId })
  for (const conversation_id of chats)
    await locked(conversation_id, async () => {
      handles.active.get(conversation_id)?.controller.abort()
      handles.active.delete(conversation_id)
      const runIds = await store.collection("runs").distinct("id", { conversation_id })
      await store.collection("run_events").deleteMany({ run_id: { $in: runIds } })
      for (const name of ["working_memory", "messages", "quiz_sessions", "activities", "runs"])
        await store.collection(name).deleteMany({ conversation_id })
      await store.collection("conversations").deleteOne({ id: conversation_id, user_id: userId })
    })
  const memory = store.collection("episodic_memory")
  const owner = { "payload.user_id": userId }
  if (await memory.findOne(owner)) {
    const base = (process.env.QDRANT_URL || "http://127.0.0.1:6333") + "/collections"
    const list = await fetch(base, { signal: AbortSignal.timeout(4000) })
    if (!list.ok) throw Error("Memory storage unavailable")
    for (const { name } of (await list.json()).result.collections) {
      if (!name.startsWith((process.env.VECTOR_PREFIX || "pn_") + "episodic_memory_")) continue
      const res = await fetch(base + "/" + encodeURIComponent(name) + "/points/delete?wait=true", {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: AbortSignal.timeout(5000),
        body: JSON.stringify({ filter: { must: [{ key: "user_id", match: { value: userId } }] } }),
      })
      if (!res.ok) throw Error("Could not remove saved memory")
    }
    await memory.deleteMany(owner)
  }
}
