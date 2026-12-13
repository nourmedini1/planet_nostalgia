type RunState = { id: string; status: string; error?: { message?: string } };

// Recover the durable run; never retry the message POST (which would duplicate it).
export async function recoverChatStream(
  conversationId: string,
  runId: string,
  get: (path: string) => Promise<any>,
) {
  const run: RunState | undefined = runId
    ? await get("/runs/" + runId)
    : (await get("/conversations/" + conversationId)).latest_run;
  if (!run)
    throw new Error("Connection interrupted before the run could be confirmed. Reload this conversation before trying again.");
  return {
    runId: run.id,
    reconnect: run.status === "running",
    error: run.status === "failed"
      ? run.error?.message || "This request could not finish."
      : run.status === "interrupted"
        ? "The server restarted. Your saved activities can be resumed."
        : "",
  };
}
