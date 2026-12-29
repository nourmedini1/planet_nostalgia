export type Run = { id: string; status: string; error?: { message?: string } }
export const running = (run?: Run | null) => run?.status === "running" || run?.status === "queued"

export function runError(run?: Run | null) {
  if (run?.status === "failed")
    return run.error?.message || "I couldn’t finish that request. Try again in a moment."
  if (run?.status === "interrupted")
    return "Your chat was interrupted. You can resume a saved activity below."
  return ""
}

// A dropped response might already have started a run. Recovery must only read.
export async function recoverStream(
  conversation: string,
  runId: string,
  get: (path: string) => Promise<{ latest_run?: Run } | Run>,
) {
  const response = await get(runId ? "/runs/" + runId : "/conversations/" + conversation)
  const run = "status" in response ? response : response.latest_run
  if (!run) throw Error("I couldn’t confirm your last message. Check the chat before sending it again.")
  return { id: run.id, reconnect: running(run), error: runError(run) }
}

export function safeURL(value?: string) {
  if (!value) return
  try {
    const url = new URL(value)
    if (url.protocol === "https:" && !url.username && !url.password) return url.href
  } catch {
    /* Skip malformed evidence links. */
  }
}
