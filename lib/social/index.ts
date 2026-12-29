import { session } from "../auth"
import { feed } from "./feed"
import { contentRoutes, commentRoutes } from "./interactions"
import { postRoutes } from "./posts"

export async function socialRoutes(req: Request, path: string[]): Promise<Response | undefined> {
  const [name, action] = path
  const route = path.join("/")
  if (name === "shows" || (name === "me" && !["feed", "posts", "saved", "artworks"].includes(action))) return
  if (!["feed", "me", "content", "comments", "uploads", "posts", "artworks"].includes(name)) return
  const viewer = (await session(req))?.account_id
  if (req.method === "GET" && ["feed", "me/feed", "me/saved"].includes(route)) return feed(req, path, viewer)
  if (name === "content" && path.length === 4) return contentRoutes(req, path, viewer)
  if (name === "comments") return commentRoutes(req, path, viewer)
  return postRoutes(req, path, viewer)
}
