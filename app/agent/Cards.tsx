import Link from "next/link"
import { useState, type Ref } from "react"
import Markdown from "react-markdown"
import { api } from "../../components/client"
import { safeURL } from "./stream"
import s from "./chat.module.css"

type Picture = { kind: string; url: string }
type Character = { name: string; images?: Picture[] }
type Source = { url: string; provider?: string; attribution?: string }
type Show = {
  id: string
  title: string
  first_air_date?: string
  genres?: string[]
  images?: Picture[]
  portraits_only?: boolean
  characters?: Character[]
  sources?: Source[]
}
export type Message = {
  id: string
  role: "user" | "assistant"
  content: string
  presentation_version?: number
  options?: string[]
  quiz_id?: string
  cards?: Show[]
  sources?: Source[]
}
export type Quiz = {
  id: string
  status: string
  answered: number
  total: number
  score: number
  question?: { id: string; question: string; options: string[] }
  last_feedback?: { correct: boolean; explanation: string; source: string }
}

function PictureBox({ src, alt }: { src?: string; alt: string }) {
  const [broken, setBroken] = useState(false)
  const url = safeURL(src)
  if (!url || broken)
    return (
      <span className={s.missing} aria-label="No picture available">
        ✦
      </span>
    )
  // Provider URLs are dynamic. Load them directly without a public image proxy.
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={alt} src={url} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
  )
}

function ShowCard({ show }: { show: Show }) {
  const [cast, setCast] = useState(show.characters)
  const [expanded, setExpanded] = useState(Boolean(show.characters?.length))
  const [error, setError] = useState(false)

  async function toggleCast() {
    setExpanded(!expanded)
    if (expanded || cast) return
    setError(false)
    try {
      const data = await api<{ characters: Character[] }>(
        "/shows/" + encodeURIComponent(show.id) + "/characters",
      )
      setCast(data.characters)
    } catch {
      setError(true)
    }
  }

  return (
    <article className={s.card}>
      {!show.portraits_only && (
        <>
          <Link href={"/shows/" + encodeURIComponent(show.id)} className={s.show}>
            <PictureBox
              src={show.images?.find((p) => p.kind === "poster")?.url}
              alt={show.title + " poster"}
            />
            <div>
              <strong dir="auto">{show.title}</strong>
              <small>
                {[show.first_air_date?.slice(0, 4), show.genres?.[0]].filter(Boolean).join(" · ")}
              </small>
              <span>Show details ↗</span>
            </div>
          </Link>
          <button className={s.castButton} aria-expanded={expanded} onClick={toggleCast}>
            {expanded ? "Hide characters −" : "See characters +"}
          </button>
        </>
      )}
      {expanded && (
        <div className={s.cast}>
          {error
            ? "Couldn’t load characters."
            : !cast
              ? "Loading…"
              : !cast.length
                ? "No characters listed yet."
                : cast.slice(0, 8).map((c, i) => (
                    <figure key={i}>
                      <PictureBox src={c.images?.find((p) => p.kind === "character")?.url} alt={c.name} />
                      <figcaption dir="auto">{c.name}</figcaption>
                    </figure>
                  ))}
        </div>
      )}
    </article>
  )
}

export function Turn({
  message,
  onChoose,
  choicesRef,
}: {
  message: Message
  onChoose?: (option: string) => void
  choicesRef?: Ref<HTMLDivElement>
}) {
  const user = message.role === "user"
  const cards = message.cards ?? []
  const refs = [...(message.sources ?? []), ...cards.flatMap((c) => c.sources ?? [])]
  const links = new Map<string, string>()
  for (const source of refs) {
    const url = safeURL(source.url)
    if (url) links.set(url, source.attribution || source.provider || new URL(url).hostname)
  }
  return (
    <article className={user ? s.outgoing : s.incoming}>
      <b>{user ? "You" : "✦ Nostalgia"}</b>
      <div dir="auto" className={s.bubble}>
        {user ? (
          message.content
        ) : (
          <Markdown
            skipHtml
            components={{
              img: () => null,
              a: ({ children, href }) =>
                safeURL(href) ? (
                  <a href={safeURL(href)} target="_blank" rel="noreferrer">
                    {children}
                  </a>
                ) : (
                  <>{children}</>
                ),
            }}
          >
            {message.content}
          </Markdown>
        )}
      </div>
      {!user && onChoose && !!message.options?.length && (
        <div ref={choicesRef} className={s.choices} dir="auto" role="group" aria-label="Suggested replies">
          {message.options.map((option) => (
            <button type="button" key={option} dir="auto" onClick={() => onChoose(option)}>
              {option}
            </button>
          ))}
        </div>
      )}
      {cards.length > 0 && (
        <div className={s.cards}>
          {cards.map((show) => (
            <ShowCard key={show.id} show={show} />
          ))}
        </div>
      )}
      {links.size > 0 && (
        <details className={s.sources}>
          <summary>Sources ({links.size})</summary>
          {[...links].map(([href, label]) => (
            <a key={href} href={href} target="_blank" rel="noreferrer">
              {label} ↗
            </a>
          ))}
        </details>
      )}
    </article>
  )
}

export function Challenge({
  quiz,
  disabled,
  onAction,
}: {
  quiz: Quiz
  disabled: boolean
  onAction: (action: number | string) => void
}) {
  const feedback = quiz.last_feedback
  const done = ["finished", "completed"].includes(quiz.status)
  return (
    <section className={s.challenge} aria-label="Cartoon quiz">
      <div className={s.quizTop}>
        <strong>{done ? "Quiz complete!" : "Cartoon quiz"}</strong>
        <b>
          Score {quiz.score} / {quiz.total}
        </b>
      </div>
      <progress value={quiz.answered} max={quiz.total} aria-label="Quiz progress" />
      {feedback && (
        <p dir="auto">
          <b>{feedback.correct ? "Correct! " : "Almost! "}</b>
          {feedback.explanation}{" "}
          {safeURL(feedback.source) && (
            <a href={safeURL(feedback.source)} target="_blank" rel="noreferrer">
              Source ↗
            </a>
          )}
        </p>
      )}
      {quiz.question && (
        <>
          <small>
            Question {quiz.answered + 1} of {quiz.total}
          </small>
          <h3 dir="auto">{quiz.question.question}</h3>
          <div className={s.options}>
            {quiz.question.options.map((choice, i) => (
              <button key={i} disabled={disabled} onClick={() => onAction(i)}>
                <b>{"ABCD"[i]}</b>
                <span dir="auto">{choice}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {!done && (
        <div className={s.controls}>
          <button disabled={disabled} onClick={() => onAction("pause")}>
            Pause quiz
          </button>
          <button disabled={disabled} onClick={() => onAction("finish")}>
            Finish now
          </button>
          <button disabled={disabled} onClick={() => onAction("cancel")}>
            Cancel quiz
          </button>
        </div>
      )}
    </section>
  )
}
