export type Run = { id: string; status: string; error?: { message?: string } }
export const running = (run?: Run | null) => run?.status === "running" || run?.status === "queued"

// Show links can prepare an editable question. Never accept arbitrary prompt text from a URL.
export async function showPrompt(
  params: URLSearchParams,
  get: (path: string) => Promise<{ title: string; first_air_date?: string }>,
) {
  const id = params.get("show")
  const quiz = params.get("quiz") === "1"
  if (!id) return quiz ? "I'd like a spoiler-light cartoon quiz. Help me pick a show." : ""
  if (!/^[\w-]{1,120}$/.test(id)) throw Error("Invalid show")
  const { title, first_air_date } = await get("/shows/" + id)
  if (!title) throw Error("Missing title")
  const year = first_air_date?.match(/^\d{4}/)?.[0]
  const subject = title + (year ? " (" + year + ")" : "")
  return quiz
    ? "Give me a spoiler-light quiz about " + subject + "."
    : "What can you tell me about " + subject + " without spoilers?"
}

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

// Old messages predate per-turn card selection. Hide repeated attachments at
// render time without editing anyone's saved conversation or explicit requests.
export function visibleTurns<
  T extends {
    role: string
    content: string
    cards?: { id: string }[]
    sources?: { url: string }[]
    presentation_version?: number
  },
>(messages: T[]): T[] {
  const seen = new Set<string>()
  const cited = new Set<string>()
  return messages.map((message, index) => {
    if (message.role !== "assistant") return message
    const asked = messages[index - 1]?.content || ""
    const legacy =
      !message.presentation_version &&
      !/poster|picture|portrait|photo|image|card|affiche|fiche|صور|ملصق|بطاق/i.test(asked)
    const cards = message.cards?.filter((card) => !legacy || !seen.has(card.id))
    const duplicate = cards && cards.length !== message.cards?.length
    const sources = duplicate ? message.sources?.filter((s) => !cited.has(s.url)) : message.sources
    for (const card of cards ?? []) seen.add(card.id)
    for (const s of sources ?? []) cited.add(s.url)
    return duplicate ? { ...message, cards, sources } : message
  })
}
