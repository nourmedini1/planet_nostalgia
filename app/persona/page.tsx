"use client"

import { use, useEffect, useState } from "react"
import Link from "next/link"
import { api } from "@/components/client"
import Home from "@/components/Home"
import { WatchlistButton } from "@/components/ShowDetails"
import css from "./persona.module.css"

type Picture = { kind: string; url: string }
type Match = {
  id: string
  title: string
  description: string
  character: { name: string; images?: Picture[] }
  show: { id: string; title: string; images?: Picture[] }
}

function Portrait({ match }: { match: Match }) {
  const [failed, setFailed] = useState(0)
  const { character, show } = match
  const image = [
    character.images?.find((p) => p.kind === "character"),
    show.images?.find((p) => p.kind === "poster"),
  ].filter((p) => p?.url.startsWith("https://"))[failed]
  if (!image)
    return (
      <div className={css.initial} aria-label="No portrait available">
        {character.name.slice(0, 1)}
      </div>
    )
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className={css.avatar}
      src={image.url}
      alt={image.kind === "character" ? character.name : show.title + " poster"}
      referrerPolicy="no-referrer"
      onError={() => setFailed(failed + 1)}
    />
  )
}

function PersonaResult({ id }: { id: string }) {
  const [match, setMatch] = useState<Match>()
  const [signedIn, setSignedIn] = useState(false)
  const [saved, setSaved] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const next = id ? "/persona?match=" + encodeURIComponent(id) : "/persona"
  const login = "/login?next=" + encodeURIComponent(next)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function read() {
      const account = await api("/auth/me", { signal }).catch(() => null)
      if (signal.aborted) return
      setSignedIn(Boolean(account?.user))
      if (!id && !account?.user) return
      const result = await api<Match>(id ? "/persona/match/" + encodeURIComponent(id) : "/me/persona/match", {
        signal,
      })
      if (signal.aborted) return
      setMatch(result)
      setSaved(!id)
    }
    read()
      .catch((e) => {
        if (!signal.aborted) setError(e.message)
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [id])

  async function save() {
    if (!match || saving) return
    setSaving(true)
    setError("")
    try {
      await api("/me/persona/match", { method: "POST", body: JSON.stringify({ id: match.id }) })
      setSaved(true)
      window.history.replaceState(null, "", "/persona")
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <p role="status">Looking for your persona…</p>
  if (!match)
    return (
      <div className={css.wrap}>
        <h1>Your Nostalgia Persona</h1>
        <div className={css.empty}>
          {error ? (
            <p role="alert">{error}</p>
          ) : (
            <p>Take the quiz to find your cartoon match or log in to see a saved persona.</p>
          )}
          <div className="row">
            <Link className="btn" href="/quiz">
              Take the quiz
            </Link>
            {!signedIn && (
              <Link className="btn pink" href={login}>
                Log in
              </Link>
            )}
          </div>
        </div>
      </div>
    )

  return (
    <div className={css.wrap}>
      <h1>You are…</h1>
      <section className={css.frame}>
        <Portrait match={match} />
        <div className={css.details}>
          <h2 dir="auto">{match.title}</h2>
          <b dir="auto">
            {match.character.name} · {match.show.title}
          </b>
          <p dir="auto">{match.description}</p>
          <div className="row">
            {signedIn ? (
              !saved && (
                <button className="btn" disabled={saving} onClick={save}>
                  {saving ? "Saving…" : "Save persona to profile"}
                </button>
              )
            ) : (
              <Link href={login} className="btn">
                Log in to save
              </Link>
            )}
            <Link className="btn" href={"/shows/" + encodeURIComponent(match.show.id)}>
              View show
            </Link>
            {signedIn && <WatchlistButton id={match.show.id} />}
            <Link href="/quiz" className={"btn " + css.retake}>
              Retake quiz
            </Link>
          </div>
          {saved && (
            <p role="status">
              Saved to your{" "}
              <Link className="plain-link" href="/profile">
                profile
              </Link>
              .
            </p>
          )}
          {error && (
            <p role="alert" className={css.error}>
              {error}
            </p>
          )}
        </div>
      </section>
    </div>
  )
}

export default function PersonaPage({
  searchParams,
}: {
  searchParams: Promise<{ match?: string | string[] }>
}) {
  const { match } = use(searchParams)
  const id = typeof match === "string" ? match : ""
  return (
    <Home page="persona" returnTo={id ? "/persona?match=" + encodeURIComponent(id) : "/persona"}>
      <PersonaResult key={id} id={id} />
    </Home>
  )
}
