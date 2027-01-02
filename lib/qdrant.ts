// Qdrant runs on an internal network. Never forward its credential through a redirect.
export function qdrant(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers)
  if (process.env.QDRANT_API_KEY) headers.set("api-key", process.env.QDRANT_API_KEY)
  return fetch((process.env.QDRANT_URL || "http://127.0.0.1:6333") + path, {
    ...init,
    headers,
    redirect: "error",
    cache: "no-store",
  })
}
