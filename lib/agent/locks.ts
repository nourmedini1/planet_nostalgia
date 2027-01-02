// One Next.js process owns chat. Serialize just the short state changes per chat,
// never the model request, so another message or Stop can interrupt immediately.
type Handles = {
  queues: Map<string, Promise<void>>
  active: Map<string, { id: string; controller: AbortController }>
  recovery?: Promise<void>
}
const globalState = globalThis as typeof globalThis & { pnHandles?: Handles }
export const handles: Handles = (globalState.pnHandles ??= { queues: new Map(), active: new Map() })
export async function locked<T>(cid: string, fn: () => Promise<T>): Promise<T> {
  const before = handles.queues.get(cid)
  let release!: () => void
  const done = new Promise<void>((resolve) => {
    release = resolve
  })
  handles.queues.set(cid, done)
  await before
  try {
    return await fn()
  } finally {
    release()
    if (handles.queues.get(cid) === done) handles.queues.delete(cid)
  }
}
