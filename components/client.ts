export async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !(init.body instanceof FormData)) headers.set("Content-Type", "application/json")
  const res = await fetch("/api/v1" + path, {
    ...init,
    headers,
    credentials: "same-origin",
    cache: "no-store",
  })
  if (res.status === 204) return undefined as T
  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const error = new Error(data?.error?.message || data?.detail || "Please try again.")
    throw Object.assign(error, { status: res.status })
  }
  return data
}
