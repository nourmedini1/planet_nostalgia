export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export function fail(status: number, message: string): never {
  throw new HttpError(status, message)
}
export function json(data: unknown, status = 200) {
  const headers = { "Cache-Control": "private, no-store" }
  return status === 204 ? new Response(null, { status, headers }) : Response.json(data, { status, headers })
}
export async function body(req: Request) {
  const text = await req.text()
  if (text.length > 64_000) fail(413, "Request too large.")
  if (!text) return {}
  try {
    return JSON.parse(text)
  } catch {
    fail(400, "Invalid JSON.")
  }
}
