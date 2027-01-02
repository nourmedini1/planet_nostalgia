import { z } from "zod"
import { askJSON } from "../claude"
import type { ToolContext } from "../context"
import { discover, providerRequest, webSearch, type Row } from "./providers"
import { characters, episodeRecord, importShow, seasonEpisodes, unique } from "./records"
import { matchesFilters, normalize, searchCatalog } from "./search"

const strings = z.array(z.string())
const planSchema = z.object({
  title_queries: strings,
  scene_clues: strings,
  retrieval_terms: strings,
  season_numbers: z.array(z.number().int()),
  web_query: z.string(),
  precision_query: z.string(),
  needs_more_clues: z.boolean(),
  follow_up: z.string(),
})
type Plan = z.infer<typeof planSchema>
const ranking = z.object({
  matches: z.array(
    z.object({
      candidate_id: z.string(),
      evidence_id: z.string(),
      evidence_quote: z.string(),
      supporting_clues: strings,
      conflicting_clues: strings,
      fit: z.enum(["strong", "possible"]),
      central_clue_support: z.enum(["distinctive", "generic", "contradicted"]),
      scene_support: z.enum(["supported", "partial", "unverified", "not_applicable"]),
    }),
  ),
  follow_up: z.string(),
})
const planPrompt = `Identify the animated series from a memory. Return this JSON shape exactly:
{"title_queries":["possible original title"],"web_query":"6-12 keywords","precision_query":"two unusual quoted details and animated series","needs_more_clues":false,"follow_up":"","scene_clues":["a specific event"],"retrieval_terms":["short phrase"],"season_numbers":[1]}.
Suggest up to 3 plausible titles to verify against real listings. Consider relevant titles from web leads, retaining strong initial hypotheses. For a premise, use empty scene_clues. For a specific event, preserve the event and translate 5-10 distinctive search terms into English for episode lookup. Include explicitly remembered seasons only.
For precision_query use the words cartoon episode plus exactly three separately quoted single nouns taken from the memory in English. Choose the initial problem, the final location or outcome and one important object, in that order. Omit guessed titles and extra words.
Distinctive occupations, relationships, goals and combinations of clues can establish a premise. Common actions or colors alone are insufficient. For vague or conflicting memories set needs_more_clues, ask a short question about just ONE missing trait in the user's language and leave title_queries empty. Choose a concrete detail that separates likely shows (the setting, the animal species, or the decade). Avoid lists of questions and details already provided. Never use a noisy search result as proof.`
const rankPrompt = `Compare these candidate cartoons and their supplied evidence to the memory. Return JSON in this exact shape:
{"matches":[{"candidate_id":"...","evidence_id":"...","evidence_quote":"...","supporting_clues":["..."],"conflicting_clues":[],"fit":"strong","central_clue_support":"distinctive","scene_support":"supported"}],"follow_up":""}.
At most three ranked distinct shows. Only include meaningful, distinctive matches, or return an empty array. Duplicate listings do not establish a remake. Select one source per likely series. Copy a verbatim substring of 8+ characters from the text of a single cited evidence item. For scenes, cite a matching episode. A similar premise, genre, color or generic setting is not proof of a scene. Mark scene_support supported, partial, unverified or not_applicable. A conflict or incomplete scene makes fit possible, never strong. Do not ignore contradictions. Unknown details are not contradictions. A distinctive combination of confirmed setting, relationship and behavior can establish a premise even when the synopsis omits a visual detail such as color. Never weaken the evidence requirement for a specific scene. For uncertainty ask one short targeted question in the user's language without guessing a title, prefacing it with a report, or mentioning evidence. Explain supporting and conflicting clues in that language.`

function anchors(text: string, terms: string[]) {
  const words = new Set(normalize(text).split(" "))
  return unique(terms.map(normalize)).filter((t) => t.split(" ").some((w) => words.has(w))).length
}

async function episodeEvidence(row: Row, plan: Plan, ctx: ToolContext) {
  const { provider, external_id } = row
  let entries: Row[] = []
  if (provider === "tvmaze") {
    const raw = await providerRequest(provider, "/shows/" + external_id + "/episodes", ctx.signal)
    entries = raw.map((ep: Row) => episodeRecord(provider, external_id, ep))
  } else if (provider === "tmdb") {
    const seasons = unique([...plan.season_numbers, 1, 2])
      .filter((n) => n > 0 && n <= 100)
      .slice(0, 3)
    const batches = await Promise.allSettled(seasons.map((n) => seasonEpisodes(external_id, n, ctx.signal)))
    ctx.signal.throwIfAborted()
    entries = batches.flatMap((batch) => (batch.status === "fulfilled" ? batch.value : []))
  }
  return entries
    .filter((ep) => ep.description)
    .map((ep) => ({
      id: ep.sources[0].id,
      kind: "episode",
      title: ep.title,
      season: ep.season,
      number: ep.number,
      text: ep.description.slice(0, 1800),
      sources: ep.sources,
      relevance: anchors(ep.title + " " + ep.description, plan.retrieval_terms),
    }))
    .sort((a, b) => b.relevance - a.relevance)
    .slice(0, 8)
}

export function verifyMatches(raw: unknown, candidates: Map<string, Row>, plan: Plan) {
  const { matches, follow_up } = ranking.parse(raw)
  const checked: Row[] = []
  for (const m of matches.slice(0, 3)) {
    const row = candidates.get(m.candidate_id)
    const evidence = row?.evidence.find((e: Row) => e.id === m.evidence_id)
    if (
      !row ||
      !evidence ||
      m.central_clue_support !== "distinctive" ||
      m.evidence_quote.trim().length < 8 ||
      !evidence.text?.includes(m.evidence_quote)
    )
      continue
    if (plan.scene_clues.length && (m.scene_support !== "supported" || evidence.kind !== "episode")) {
      if (m.conflicting_clues.length >= 2 && anchors(evidence.text, plan.retrieval_terms) < 2) continue
      m.fit = "possible"
    }
    if (m.conflicting_clues.length) m.fit = "possible"
    checked.push({ ...m, evidence, row })
  }
  return { matches: checked, follow_up }
}

export async function identifyShow(clues: Row, ctx: ToolContext) {
  const { signal, language } = ctx
  const fallback = {
    fr: "Quel détail te revient sur le personnage principal ?",
    ar: "ماذا تتذكر عن الشخصية الرئيسية؟",
    en: "What do you remember about the main character?",
  }[language]
  const query = [clues.title, clues.character_name, clues.appearance, clues.description]
    .filter(Boolean)
    .join(" ")
  const clarify = (follow_up?: string) => ({
    results: [],
    total: 0,
    needs_clarification: true,
    follow_up: follow_up || fallback,
  })
  if (!query.trim()) return clarify()
  const [local, rawPlan] = await Promise.all([
    searchCatalog(query, clues.filters, 3, 0, signal, clues),
    process.env.ANTHROPIC_API_KEY
      ? askJSON(planPrompt, { clues, language }, signal, undefined, planSchema)
      : null,
  ])
  if (!rawPlan) return local.needs_clarification ? clarify() : local
  let plan = planSchema.parse(rawPlan)
  if (plan.needs_more_clues) return clarify(plan.follow_up)
  let follow_up = plan.follow_up
  const scene = plan.scene_clues.length > 0
  const candidates = new Map<string, Row>()
  const searched = new Set<string>()
  const errors: string[] = []
  async function research() {
    if (!process.env.SERPER_API_KEY) return
    const queries = unique([plan.web_query, plan.precision_query]).slice(0, scene ? 2 : 1)
    const pages = await Promise.all(
      queries.map((q) =>
        webSearch(q, signal).catch(() => {
          signal.throwIfAborted()
          errors.push("web")
          return []
        }),
      ),
    )
    const leads = pages.flat().map(({ title, snippet }) => ({ title, snippet }))
    if (!leads.length) return
    const initial = plan
    plan = planSchema.parse(
      await askJSON(
        planPrompt,
        { clues, language, initial_hypotheses: initial.title_queries, web_leads: leads },
        signal,
        undefined,
        planSchema,
      ),
    )
    plan.title_queries = unique([...plan.title_queries, ...initial.title_queries]).slice(0, 3)
    if (scene && !plan.scene_clues.length) plan.scene_clues = initial.scene_clues
  }
  // Preserve independent title hypotheses when web snippets favor a different series.
  const firstIdeas = plan.title_queries
  if (scene) await research()
  if (plan.needs_more_clues) return clarify(plan.follow_up)
  let matches: Row[] = []
  for (let attempt = 0; attempt < 2; attempt++) {
    const titles = unique<string>([clues.title, ...plan.title_queries, ...firstIdeas])
      .filter((t) => !searched.has(t))
      .slice(0, 3)
    const discoveries = await Promise.all(titles.map((t) => discover(t.slice(0, 200), signal)))
    for (const [i, batch] of discoveries.entries()) {
      searched.add(titles[i])
      errors.push(...batch.provider_errors.map((e) => e.provider))
      for (const row of batch.candidates) {
        const key = row.provider + ":" + row.external_id
        if (!candidates.has(key))
          candidates.set(key, {
            ...row,
            candidate_id: key,
            exact: normalize(row.title) === normalize(titles[i]),
          })
      }
    }
    for (const { show } of local.results) {
      const provider = ["tmdb", "tvmaze"].find((p) => show.external_ids?.[p])
      const external_id = provider ? show.external_ids[provider] : show.id
      const candidate_id = (provider ?? "saved") + ":" + external_id
      const cast = (await characters(show.id)).slice(0, 20)
      const names = cast
        .map((c) =>
          [c.name, c.description, ...(c.traits || []).map((t: Row) => t.text)].filter(Boolean).join(" "),
        )
        .join(", ")
      const info = candidates.get(candidate_id) ?? {
        provider,
        external_id,
        candidate_id,
        title: show.title,
        date: show.first_air_date,
        sources: show.sources,
        description: show.descriptions?.en || Object.values(show.descriptions || {})[0] || "",
      }
      info.local = show
      info.cast = names.slice(0, 1800)
      candidates.set(candidate_id, info)
    }
    if (candidates.size) {
      const rows = [...candidates.values()].sort((a, b) => Number(!!b.exact) - Number(!!a.exact))
      for (const r of rows) {
        r.evidence ??= [
          { id: r.candidate_id + ":synopsis", kind: "synopsis", text: r.description, sources: r.sources },
        ]
        if (r.cast && !r.evidence.some((e: Row) => e.kind === "cast"))
          r.evidence.push({ id: r.candidate_id + ":cast", kind: "cast", text: r.cast, sources: r.sources })
      }
      // A title search returns a plot but generally omits the character list.
      // Verify names against actual credits before ranking a remembered character.
      if (!scene && (clues.character_name || clues.appearance)) {
        await Promise.all(
          rows
            .filter((r) => r.provider === "tvmaze" && !r.cast && !r.checked)
            .slice(0, 3)
            .map(async (r) => {
              r.checked = true
              try {
                const cast = await providerRequest("tvmaze", "/shows/" + r.external_id + "/cast", signal)
                const names = unique<string>(cast.map((credit: Row) => credit.character?.name)).slice(0, 30)
                if (names.length)
                  r.evidence.push({
                    id: r.candidate_id + ":cast",
                    kind: "cast",
                    text: names.join(", "),
                    sources: r.sources,
                  })
              } catch {
                signal.throwIfAborted()
                errors.push("characters")
              }
            }),
        )
      }
      if (scene)
        await Promise.all(
          rows
            .filter((r) => r.provider && !r.checked)
            .slice(0, 6)
            .map(async (r) => {
              r.checked = true
              try {
                r.evidence.push(...(await episodeEvidence(r, plan, ctx)))
              } catch {
                signal.throwIfAborted()
                errors.push("episodes")
              }
            }),
        )
      const evidence = rows.slice(0, 15).map((row) => ({
        candidate_id: row.candidate_id,
        title: row.title,
        date: row.date,
        evidence: row.evidence.map((e: Row) => ({ id: e.id, kind: e.kind, text: e.text, title: e.title })),
      }))
      const raw = await askJSON(
        rankPrompt,
        { clues, language, scene_clues: plan.scene_clues, candidates: evidence },
        signal,
        undefined,
        ranking,
      )
      let verified = verifyMatches(raw, candidates, plan)
      // A useful match may be rejected because the model paraphrased the quote.
      // Require a new exact citation against the same evidence, never relax the check.
      if (
        !attempt &&
        !verified.matches.length &&
        raw.matches?.some((m: Row) => m.fit === "strong" && m.central_clue_support === "distinctive")
      ) {
        const corrected = await askJSON(
          rankPrompt +
            " The earlier citation did not verify. Pick a short exact, contiguous quote from the supplied item or leave matches empty.",
          { clues, language, scene_clues: plan.scene_clues, candidates: evidence },
          signal,
          undefined,
          ranking,
        )
        verified = verifyMatches(corrected, candidates, plan)
      }
      matches = verified.matches
      follow_up = verified.follow_up || follow_up
    }
    if (attempt || matches.some((m) => m.fit === "strong")) break
    if (scene) {
      const alternate = await askJSON(
        planPrompt +
          " None of the excluded titles had the described episode. Consider the setting and recurring situation rather than just individual words. Propose different shows, and make a web query using two rare events without any title.",
        { clues, language, excluded: [...searched] },
        signal,
        undefined,
        planSchema,
      )
      const revised = planSchema.parse(alternate)
      if (revised.needs_more_clues) break
      plan = { ...revised, scene_clues: plan.scene_clues }
      if (process.env.SERPER_API_KEY) {
        plan.precision_query = plan.web_query
        await research()
      }
    } else if (process.env.SERPER_API_KEY) await research()
    if (![...firstIdeas, ...plan.title_queries].some((q) => !searched.has(q))) break
  }

  const results: Row[] = []
  for (const { row, ...match } of matches) {
    await ctx.check()
    let show = row.local
    if (!show) {
      try {
        show = await importShow(row.provider, row.external_id, ctx)
      } catch {
        await ctx.check()
        errors.push(row.provider)
        continue
      }
    }
    if (results.some((r) => r.show.id === show.id) || !matchesFilters(show, clues.filters)) continue
    if (clues.filters?.min_rating && !local.results.some((r) => r.show.id === show.id)) continue
    results.push({ ...match, show, score: match.fit === "strong" ? 0.9 : 0.55 })
  }
  const uncertain = results[0]?.fit !== "strong" || results.filter((r) => r.fit === "strong").length > 1
  return {
    results,
    total: results.length,
    needs_clarification: uncertain,
    follow_up: uncertain ? follow_up || fallback : null,
    provider_errors: unique(errors),
    api_title_queries: [...searched],
  }
}
