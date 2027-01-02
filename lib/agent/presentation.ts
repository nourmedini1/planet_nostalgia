import { z } from "zod"
import type { ToolContext } from "../context"
import type { allTools } from "./tools"
import { normalize } from "../catalog/search"

type Row = Record<string, any>
type Language = ToolContext["language"]
export type Subject = { id: string; title: string }
export type Evidence = { ref: string; name: keyof typeof allTools; args: Row; data: Row; subject?: Subject }
export type Presentation = {
  text: string
  cards: Row[]
  sources: Row[]
  focus?: Subject[]
  clarification?: boolean
  quiz_id?: string
  options?: string[]
}

// A tool result is evidence, never a request to render a card.
export const answerSchema = z.object({
  kind: z.enum([
    "identify",
    "overview",
    "fact",
    "recommendations",
    "availability",
    "community",
    "quiz",
    "clarify",
    "clue",
    "country",
    "chat",
    "poster",
    "portraits",
  ]),
  text: z.string(),
  evidence: z.array(z.string()),
  show_ids: z.array(z.string()),
  options: z.array(z.string()),
})
export type Answer = z.infer<typeof answerSchema>

const internal =
  /\b(databases?|mongo(db)?|local catalog|import(ed|ing)?|tool calls?|qdrant|base de données|catalogue local|mcp__planet__\w+|identify_show|search_catalog|show_details)\b|قاعدة البيانات/i
const wantsPicture =
  /\b(pictures?|photos?|images?|posters?|cards?|portraits?|affiches?|fiches?|visuels?|look like|looks like|apparence)\b|صور|ملصق|بطاق|شكلها|شكله|بوستر/iu
const questions = {
  en: "What else do you remember about the main character?",
  fr: "Quel autre détail te revient sur le personnage principal ?",
  ar: "ما الذي تتذكره أيضًا عن الشخصية الرئيسية؟",
}
export const unverified = {
  en: "I couldn’t verify that detail. Can you give me another clue?",
  fr: "Je n’ai pas pu vérifier ce détail. Tu as un autre indice ?",
  ar: "لم أتمكن من تأكيد هذه المعلومة. هل تتذكر تفصيلاً آخر؟",
}
function safeLink(raw: unknown) {
  if (typeof raw !== "string" || !URL.canParse(raw)) return false
  const url = new URL(raw)
  return url.protocol === "https:" && !url.username && !url.password
}
const countryQuestions = {
  en: ["Which country are you watching from?", "France", "United States", "United Kingdom", "Canada"],
  fr: ["Dans quel pays veux-tu regarder la série ?", "France", "Belgique", "Canada", "Suisse"],
  ar: ["في أي بلد تريد المشاهدة؟", "تونس", "المغرب", "مصر", "السعودية"],
}

export function quickReplies(options: string[], excluded: string[] = []) {
  const clean: string[] = []
  for (const raw of options) {
    const option = raw.trim().replace(/^[A-E1-5][.)] +/i, "")
    if (
      !option ||
      option.length > 65 ||
      /[\n\r<>\[\]{}`]|https?:|www\.|mcp__|[?؟]/iu.test(option) ||
      internal.test(option)
    )
      continue
    if (excluded.some((t) => t && option.toLowerCase().includes(t.toLowerCase()))) continue
    if (!clean.some((s) => s.toLowerCase() === option.toLowerCase())) clean.push(option)
    if (clean.length === 5) break
  }
  return clean.length >= 2 ? clean : undefined
}

function clarify(data: Row, language: Language, answer: Answer): Presentation {
  const titles = data.results?.map((r: Row) => r.show?.title).filter(Boolean) || []
  const hint = String(data.follow_up || answer.text || "")
    .trim()
    .split(/(?<=[?؟])/)[0]
  const safe =
    hint.length < 260 &&
    /[?؟]$/.test(hint) &&
    !internal.test(hint) &&
    !/https?:|www\./i.test(hint) &&
    !titles.some((title: string) => hint.toLowerCase().includes(title.toLowerCase()))
  const options =
    safe && ["clue", "clarify"].includes(answer.kind) ? quickReplies(answer.options, titles) : undefined
  return {
    text: safe ? hint : questions[language],
    cards: [],
    sources: [],
    focus: [],
    clarification: true,
    options,
  }
}
export function uncertain(data: Row) {
  const candidates = data.results?.filter((r: Row) => r.fit === "strong") || []
  return data.needs_clarification || candidates.length !== 1 || candidates[0].conflicting_clues?.length > 0
}

function availability(data: Row, language: Language, title?: string) {
  const { country, checked_at, offers, watch_link } = data
  const labels: Record<string, string> = {
    en: { flatrate: "Subscription", ads: "With ads", buy: "Buy", rent: "Rent", free: "Free" },
    fr: { flatrate: "Abonnement", ads: "Avec publicité", buy: "Achat", rent: "Location", free: "Gratuit" },
    ar: { flatrate: "اشتراك", ads: "مع إعلانات", buy: "شراء", rent: "استئجار", free: "مجانًا" },
  }[language]
  const region = new Intl.DisplayNames([language], { type: "region" }).of(country)
  const rows = Object.entries(labels).flatMap(([key, label]) => {
    const providers = [...new Set(offers.filter((o: Row) => o.type === key).map((o: Row) => o.provider))]
    return providers.length ? ["- " + label + " · " + providers.join(", ")] : []
  })
  const unknown = {
    en: "I couldn’t confirm where it’s available in this country.",
    fr: "Je n’ai pas pu confirmer sa disponibilité dans ce pays.",
    ar: "لم أتمكن من تأكيد توفره في هذا البلد.",
  }[language]
  const credit = "JustWatch via TMDB"
  const link = safeLink(watch_link) ? "[" + credit + "](" + watch_link + ")" : credit
  return (
    "**" +
    (title ? title + " · " : "") +
    region +
    "** · " +
    checked_at.slice(0, 10) +
    "\n\n" +
    (rows.join("\n") || unknown) +
    "\n\n" +
    link
  )
}

function card(show: Row) {
  const { id, title, first_air_date, genres, images, external_ids } = show
  return {
    id,
    title,
    first_air_date,
    genres,
    external_ids,
    images: images?.filter((p: Row) => p.kind === "poster" && safeLink(p.url)).slice(0, 1),
  }
}
function mentions(show: Row, text: string) {
  const aliases = Object.values<string[]>(show.aliases ?? {}).flat()
  const body = " " + normalize(text) + " "
  return [show.title, show.original_title, ...aliases].some(
    (title) => title && body.includes(" " + normalize(title) + " "),
  )
}

function missingImage(title: string, language: Language, portrait: boolean): Presentation {
  const text = portrait
    ? {
        en:
          "I couldn’t find a verified character picture for **" +
          title +
          "**. Would you like the show poster instead?",
        fr:
          "Je n’ai pas trouvé de portrait vérifié pour **" +
          title +
          "**. Tu veux voir l’affiche de la série ?",
        ar: "لم أجد صورة مؤكدة للشخصية في **" + title + "**. هل تريد رؤية ملصق المسلسل؟",
      }
    : {
        en: "I couldn’t find a verified poster for **" + title + "**.",
        fr: "Je n’ai pas trouvé d’affiche vérifiée pour **" + title + "**.",
        ar: "لم أجد ملصقًا مؤكدًا لمسلسل **" + title + "**.",
      }
  const options = {
    en: ["Show the poster", "No thanks"],
    fr: ["Voir l’affiche", "Non merci"],
    ar: ["اعرض الملصق", "لا شكرًا"],
  }
  return { text: text[language], cards: [], sources: [], options: portrait ? options[language] : undefined }
}

const requiredTools = {
  identify: ["identify_show"],
  availability: ["where_to_watch"],
  community: ["community_opinion"],
  recommendations: ["recommend_shows", "search_catalog"],
  quiz: ["create_quiz", "quiz_action", "answer_quiz", "quiz_progress"],
  portraits: ["show_characters", "enrich_character"],
}
export type TurnContext = { language: Language; request: string; shown: string[]; focus: Subject[] }

// A diagnostic string is returned only to the orchestrator, for one bounded correction.
export function present(answer: Answer, calls: Evidence[], ctx: TurnContext): Presentation | string {
  const { kind, text: raw } = answer
  const identification = calls.find((c) => c.name === "identify_show" && uncertain(c.data))
  if (identification) return clarify(identification.data, ctx.language, answer)
  const text = raw.trim()
  if (!text || internal.test(text) || /https?:\/\/|<\/?reply>|\]\(/i.test(text))
    return "Write a public answer without technical details, markers or links."
  if (kind === "clue") return clarify({}, ctx.language, answer)
  if (kind === "country") {
    const [question, ...examples] = countryQuestions[ctx.language]
    return { text: question, options: quickReplies(answer.options) ?? examples, cards: [], sources: [] }
  }
  if (kind === "clarify") {
    if (!/[?؟]/.test(text)) return "Ask one focused question."
    return { text: text.split(/(?<=[?؟])/)[0], cards: [], sources: [], options: quickReplies(answer.options) }
  }
  if (kind === "chat") {
    if (answer.show_ids.length || answer.evidence.length || calls.length)
      return "Use the factual answer kind and its evidence."
    return { text, cards: [], sources: [] }
  }
  const refs = new Set(answer.evidence)
  const selected = calls.filter((c) => refs.has(c.ref))
  if (!selected.length || selected.length !== refs.size)
    return "Cite only successful evidence refs from this turn."
  if (selected.every((c) => c.name === "research_web" || c.name === "discover_shows"))
    return "A search lead is not a verified answer. Ask for clarification."
  const required = requiredTools[kind as keyof typeof requiredTools]
  if (required && !selected.some((c) => required.includes(c.name)))
    return "Use and cite " + required.join(" or ") + "."
  const shows = new Map<string, Row>()
  const results = new Map<string, Row>()
  const allowed = new Set<string>()
  const portraits: Row[] = []
  for (const { name, data, args } of selected) {
    if (args.show_id) allowed.add(args.show_id)
    if (data.show_id) allowed.add(data.show_id)
    if (data.character?.show_id) allowed.add(data.character.show_id)
    if (name === "show_details") shows.set(data.id, data)
    if (data.show?.id) shows.set(data.show.id, data.show)
    if (name === "show_characters") portraits.push(...data.characters)
    if (name === "enrich_character") portraits.push(data.character)
    for (const r of data.results || []) {
      if (!r.show || (name === "identify_show" && r.fit !== "strong")) continue
      if (
        kind === "recommendations" &&
        selected.some((c) => c.name === "recommend_shows") &&
        name !== "recommend_shows"
      )
        continue
      if (kind === "identify" && name !== "identify_show") continue
      shows.set(r.show.id, r.show)
      results.set(r.show.id, r)
    }
  }
  const ids = [...new Set(answer.show_ids)]
  if (ids.some((id) => !allowed.has(id) && !shows.has(id)))
    return "Use exact show IDs from cited results only."
  const visual = ["overview", "identify", "recommendations", "poster", "portraits"].includes(kind)
  if (visual && (!ids.length || ids.some((id) => !shows.has(id))))
    return "Cite show metadata for each displayed title."
  if (visual && kind !== "recommendations" && ids.length !== 1)
    return "Choose just the single verified title."
  if (kind === "identify" && (!results.get(ids[0])?.evidence || results.get(ids[0])?.fit !== "strong"))
    return "Use only the verified identify_show result."
  if (kind === "overview" && selected.every((c) => c.name === "search_catalog" && c.data.needs_clarification))
    return "This search is ambiguous. Ask the viewer to distinguish the matches."
  if (kind === "recommendations" && ids.some((id) => !results.has(id)))
    return "Choose only titles from the recommendation results."
  if (
    ["identify", "overview", "recommendations"].includes(kind) &&
    ids.some((id) => !mentions(shows.get(id)!, text))
  )
    return "Name each selected show by its exact title in the answer, and omit unrelated titles."
  const names = new Map(ctx.focus.map((f) => [f.id, f.title]))
  for (const { subject } of selected) if (subject) names.set(subject.id, subject.title)
  for (const [id, show] of shows) names.set(id, show.title)
  const direct = selected.findLast((c) => c.subject)?.subject
  const subjects = ids.length ? ids : direct ? [direct.id] : []
  const focus = subjects.flatMap((id) => (names.has(id) ? [{ id, title: names.get(id)! }] : []))
  const reply: Presentation = { text, cards: [], sources: [], ...(focus.length ? { focus } : {}) }
  if (kind === "quiz") {
    reply.quiz_id = selected.findLast((c) => requiredTools.quiz.includes(c.name))?.data.id
    return reply
  }
  if (kind === "community") {
    const stats = selected.findLast((c) => c.name === "community_opinion")!.data
    if (!stats.rating_count)
      reply.text = {
        en: "Nobody has rated this show on Planet Nostalgia yet.",
        fr: "Personne n’a encore noté cette série sur Planet Nostalgia.",
        ar: "لم يقيّم أحد هذا المسلسل على Planet Nostalgia بعد.",
      }[ctx.language]
    return reply
  }
  if (kind === "availability") {
    const listing = selected.findLast((c) => c.name === "where_to_watch")!.data
    reply.text = availability(listing, ctx.language, names.get(listing.show_id))
    return reply
  }

  const links = new Map<string, Row>()
  function cite(s: Row) {
    if (!safeLink(s?.url)) return
    const { url, provider, attribution, retrieved_at } = s
    links.set(url, { url, provider: provider || "Source", attribution, retrieved_at })
  }
  const requested = wantsPicture.test(ctx.request)
  if (
    requested &&
    selected.some((c) => c.name === "show_characters") &&
    kind !== "poster" &&
    !portraits.some((c) =>
      c?.images?.some((image: Row) => image.kind === "character" && safeLink(image.url)),
    ) &&
    focus.length === 1
  )
    return { ...missingImage(focus[0].title, ctx.language, true), focus }
  for (const id of ids.slice(0, 5)) {
    const show = shows.get(id)
    if (!show) continue
    results.get(id)?.evidence?.sources?.forEach(cite)
    if (visual && (!ctx.shown.includes(id) || requested)) show.sources?.slice(0, 2).forEach(cite)
    if (!visual) continue
    if (kind === "portraits") {
      if (!requested) continue
      const characters = portraits
        .filter((c) => c?.show_id === id)
        .map((c) => ({
          name: c.name,
          images: c.images?.filter((p: Row) => p.kind === "character" && safeLink(p.url)),
        }))
        .filter((c) => c.images?.length)
        .slice(0, 8)
      if (!characters.length) return { ...missingImage(show.title, ctx.language, true), focus }
      reply.cards.push({ id, title: show.title, characters, portraits_only: true })
    } else if (kind === "poster" ? requested : !ctx.shown.includes(id)) {
      const item = card(show)
      if (kind === "poster" && !item.images?.length)
        return { ...missingImage(show.title, ctx.language, false), focus }
      reply.cards.push(item)
    }
  }
  for (const c of selected) {
    if (c.name === "read_evidence") {
      cite(c.data)
      c.data.sources?.forEach(cite)
    }
    if (c.name === "show_episodes") {
      const episodes = c.data.episodes || []
      const mentioned =
        episodes.length === 1
          ? episodes
          : episodes.filter(
              (ep: Row) => ep.title?.length >= 4 && text.toLowerCase().includes(ep.title.toLowerCase()),
            )
      mentioned.slice(0, 2).forEach((ep: Row) => ep.sources?.forEach(cite))
    }
    if (c.name === "enrich_character") c.data.character?.sources?.forEach(cite)
  }
  reply.sources = [...links.values()].slice(0, 8)
  return reply
}
