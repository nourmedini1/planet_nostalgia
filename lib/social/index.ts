import { session } from "../auth"
import { feed } from "./feed"
import { contentRoutes, commentRoutes } from "./interactions"
import { postRoutes } from "./posts"
import { artists, dashboard, watchlist } from "./products"
import { reviewRoutes } from "./reviews"

export async function socialRoutes(req: Request, path: string[]): Promise<Response | undefined> {
  const [name, action, id] = path
  const route = path.join("/")
  if (name === "me" && action === "watchlist" && path.length <= 3) return watchlist(req, id)
  if (req.method === "GET" && route === "me/artist/dashboard") return dashboard(req)
  if (name === "shows" && path.length === 3 && ["review", "reviews"].includes(id)) {
    return reviewRoutes(req, path, (await session(req))?.account_id)
  }
  if (!["feed", "me", "content", "comments", "uploads", "posts", "artworks", "artists"].includes(name)) return
  const viewer = (await session(req))?.account_id
  if (req.method === "GET" && name === "artists" && path.length <= 2) return artists(req, action, viewer)
  if (req.method === "GET" && ["feed", "me/feed", "me/saved", "me/liked"].includes(route))
    return feed(req, path, viewer)
  if (name === "content" && path.length === 4) return contentRoutes(req, path, viewer)
  if (name === "comments") return commentRoutes(req, path, viewer)
  return postRoutes(req, path, viewer)
}
