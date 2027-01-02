"use client"

import Link from "next/link"
import { useState, useEffect } from "react"
import { api } from "@/components/client"
import Home from "@/components/Home"
import { WatchlistButton } from "@/components/ShowDetails"
import css from "./random.module.css"

type Show = {
  id: string
  title: string
  images?: { kind: string; url: string }[]
  first_air_date?: string
  genres?: string[]
  descriptions?: Record<string, string>
}

function Spotlight({ show, signedIn }: { show: Show; signedIn: boolean }) {
  const [broken, setBroken] = useState(false)
  const src = show.images?.find((p) => p.kind === "poster" && p.url.startsWith("https://"))?.url
  const story = show.descriptions?.en || Object.values(show.descriptions ?? {}).find(Boolean)
  const link = "/shows/" + encodeURIComponent(show.id)
  return (
    <article className={css.feature}>
      <Link href={link} aria-label={show.title}>
        {!broken && src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className={css.poster}
            src={src}
            alt={show.title + " poster"}
            referrerPolicy="no-referrer"
            onError={() => setBroken(true)}
          />
        ) : (
          <span className={css.poster} aria-label="No poster available">
            ✻
          </span>
        )}
      </Link>
      <div className={css.story}>
        <h2 dir="auto">{show.title}</h2>
        <b>
          {[show.first_air_date?.slice(0, 4), ...(show.genres?.slice(0, 3) ?? [])]
            .filter(Boolean)
            .join(" · ")}
        </b>
        {story && <p dir="auto">{story}</p>}
        <div className="row">
          <Link href={link} className="btn">
            Show details
          </Link>
          {signedIn ? (
            <WatchlistButton id={show.id} />
          ) : (
            <Link className="btn pink" href="/login?next=/random">
              Log in to save
            </Link>
          )}
        </div>
      </div>
    </article>
  )
}

export default function RandomPage() {
  const [daily, setDaily] = useState<Show>()
  const [suggestion, setSuggestion] = useState<Show>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [signedIn, setSignedIn] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    Promise.all([
      api<{ show: Show }>("/shows/of-the-day", { signal }),
      api("/auth/me", { signal }).catch(() => null),
    ])
      .then(([data, account]) => {
        if (!signal.aborted) {
          setDaily(data.show)
          setSignedIn(Boolean(account?.user))
        }
      })
      .catch((err) => {
        if (!signal.aborted) setError(err.message)
      })
    return () => controller.abort()
  }, [])

  async function roll() {
    setBusy(true)
    setError("")
    try {
      let { show } = await api<{ show: Show }>("/shows/random")
      if (show.id === (suggestion || daily)?.id) show = (await api<{ show: Show }>("/shows/random")).show
      setSuggestion(show)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Home page="random">
      <div className={css.wrap}>
        <h1>Cartoon of the day</h1>
        {daily ? (
          <>
            <Spotlight show={daily} signedIn={signedIn} />
            <div className={css.roll}>
              <button type="button" className="btn pink" disabled={busy} onClick={roll}>
                {busy ? "Picking a cartoon…" : suggestion ? "Try another" : "Press to be impressed"}
              </button>
            </div>
            {suggestion && (
              <div className={css.result} aria-live="polite">
                <strong dir="auto">{suggestion.title}</strong>
                <Link className="plain-link" href={"/shows/" + encodeURIComponent(suggestion.id)}>
                  Explore →
                </Link>
              </div>
            )}
          </>
        ) : (
          !error && <p role="status">Finding today’s cartoon…</p>
        )}
        {error && (
          <div className="panel row">
            <p role="alert">{error}</p>
            <Link className="btn" href="/library">
              Browse the library
            </Link>
          </div>
        )}
      </div>
    </Home>
  )
}
