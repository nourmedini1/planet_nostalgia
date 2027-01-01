export type AccountPageProps = {
  searchParams: Promise<{ next?: string | string[]; mode?: string | string[] }>
}

// Only allow local page paths and the quiz's explicit match link after authentication.
export function destination(next: unknown) {
  if (typeof next !== "string" || next.length > 512) return "/"
  if (/^\/persona\?match=[a-zA-Z0-9_-]+$/.test(next)) return next
  if (!/^\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/i.test(next)) return "/"
  return /^\/(?:api|logout|login|signup)(?:\/|$)/i.test(next) ? "/" : next
}
