import { z } from "zod"
import { catalogTools } from "../catalog"
import { reviewEvidence } from "../social/reviews"
import type { ToolContext } from "../context"
import { quizTools } from "./quizzes"

const opinion = z.object({
  show_id: z.string().min(1),
  allow_spoilers: z.boolean().default(false),
  language: z.enum(["en", "fr", "ar"]).optional(),
})
export const allTools = {
  ...catalogTools,
  community_opinion: {
    schema: opinion,
    description:
      "Get real Planet Nostalgia ratings, sample size and review excerpts. Summarize only these. Fewer than five reviews means no consensus.",
    async run(a: z.infer<typeof opinion>) {
      const data = await reviewEvidence(a.show_id, a.allow_spoilers)
      return {
        ...data,
        can_claim_consensus: data.can_claim_consensus && data.sample_count >= 5,
        reviews: data.reviews.map((r) => ({ rating: r.rating, comment: r.comment.slice(0, 450) })),
      }
    },
  },
  ...quizTools,
} satisfies Record<
  string,
  { description: string; schema: z.ZodObject; run: (args: any, ctx: ToolContext) => Promise<unknown> }
>
