import { agentRoutes } from "@/lib/agent/routes"
import { catalogRoutes } from "@/lib/catalog"
import { personaRoutes } from "@/lib/persona"
import { preferenceRoutes } from "@/lib/preferences"
import { socialRoutes } from "@/lib/social"
import { authRoutes } from "@/lib/auth"
import { ZodError } from "zod"
import { qdrant } from "@/lib/qdrant"
import { db } from "@/lib/db"
import { json, HttpError, fail } from "@/lib/http"

export const runtime = "nodejs"
async function handle(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  try {
    const { path } = await params
    const origin = req.headers.get("origin")
    const expected = process.env.PUBLIC_ORIGIN
    if (
      req.method !== "GET" &&
      (req.headers.get("sec-fetch-site") === "cross-site" ||
        (origin &&
          (expected
            ? origin !== expected
            : !URL.canParse(origin) || new URL(origin).host !== req.headers.get("host"))))
    ) {
      fail(403, "Cross-site requests are not allowed.")
    }
    if (path.join("/") === "health" && req.method === "GET") {
      await (await db()).command({ ping: 1 })
      const vectors = await qdrant("/collections", {
        signal: AbortSignal.timeout(2500),
      })
        .then(async (r) => {
          await r.body?.cancel()
          return r.ok
        })
        .catch(() => false)
      return json({ ok: true, semantic_ready: vectors, agent_mode: process.env.AGENT_MODE || "catalog" })
    }
    // Only the primary owns in-memory abort handles, recovery and quiz locks.
    if (
      process.env.PN_ROLE === "web" &&
      (["conversations", "quizzes", "runs"].includes(path[0]) ||
        (path.join("/") === "auth/me" && req.method === "DELETE"))
    )
      fail(503, "Please retry this request.")
    const auth = await authRoutes(req, path)
    if (auth) return auth
    const social = await socialRoutes(req, path)
    if (social) return social
    const match = await personaRoutes(req, path)
    if (match) return match
    const preference = await preferenceRoutes(req, path)
    if (preference) return preference
    const catalog = await catalogRoutes(req, path)
    if (catalog) return catalog
    const agent = await agentRoutes(req, path)
    if (agent) return agent
    return json({ detail: "Route not found." }, 404)
  } catch (error) {
    if (error instanceof HttpError) return json({ detail: error.message }, error.status)
    if (error instanceof ZodError)
      return json({ detail: error.issues[0]?.message || "Check your input." }, 422)
    if ((error as { code?: number })?.code === 11000) return json({ detail: "Already exists." }, 409)
    console.error("Request failed", error instanceof Error ? error.name : "Unknown error")
    return json({ detail: "This request could not be completed." }, 500)
  }
}
export { handle as GET, handle as POST, handle as PATCH, handle as PUT, handle as DELETE }
