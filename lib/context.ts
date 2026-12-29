export type ToolContext = {
  userId: string
  conversationId: string
  runId: string
  signal: AbortSignal
  check: () => Promise<void>
  language: "en" | "fr" | "ar"
}
