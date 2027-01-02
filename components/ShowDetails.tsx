"use client"

import Link from "next/link"
import { useEffect, useState, type FormEvent } from "react"
import { api } from "./client"
import { SocialCard } from "./Community"
import css from "./ShowDetails.module.css"

type Row = Record<string, any>
type User = { id: string; display_name: string; role: string; avatar_url?: string } | null

function useData(path: string, revision = 0): { data?: Row; error?: string } {
  const [result, setResult] = useState<{ path: string; data?: Row; error?: string }>({ path: "" })
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    api(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ path, data })
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ path, error: error.message })
      })
    return () => controller.abort()
  }, [path, revision])
  return result.path === path ? result : {}
}

function ImageTile({ item, kind = "poster" }: { item: Row; kind?: "poster" | "character" }) {
  const [missing, setMissing] = useState(false)
  const src = item.images?.find((i: Row) => i.kind === kind)?.url
  if (missing || !src?.startsWith("https://"))
    return (
      <span className={css.fallback} aria-label="Picture unavailable">
        {(item.name || item.title)?.slice(0, 1)}
      </span>
    )
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className={css.picture}
      src={src}
      alt={item.name || item.title}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setMissing(true)}
    />
  )
}

export function WatchlistButton({ id }: { id: string }) {
  const path = "/me/watchlist/" + encodeURIComponent(id)
  const { data, error } = useData(path)
  const [saved, setSaved] = useState<boolean>()
  const [busy, setBusy] = useState(false)
  const [warning, setWarning] = useState("")
  const active = saved ?? data?.saved
  async function toggle() {
    setBusy(true)
    try {
      await api(path, { method: active ? "DELETE" : "POST" })
      setSaved(!active)
      setWarning("")
    } catch (e) {
      setWarning((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button
        className={"btn" + (active ? " pink" : "")}
        aria-pressed={!!active}
        disabled={busy || !data}
        onClick={toggle}
      >
        {active ? "✓ In watchlist" : "+ Add to watchlist"}
      </button>
      {(error || warning) && <span role="alert">{error || warning}</span>}
    </>
  )
}

function Composer({ path, mine, refresh }: { path: string; mine?: Row; refresh: () => void }) {
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState("")
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    setBusy(true)
    setFeedback("")
    try {
      await api(path + "/review", {
        method: "PUT",
        body: JSON.stringify({
          rating: Number(form.get("rating")),
          comment: form.get("comment"),
          language: form.get("language"),
          contains_spoilers: form.has("spoilers"),
        }),
      })
      setFeedback("Your review is saved.")
      refresh()
    } catch (e) {
      setFeedback((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={submit} className={"panel " + css.form}>
      <div className="row">
        <label>
          Your rating{" "}
          <select name="rating" required defaultValue={mine?.rating ?? ""}>
            <option value="" disabled>
              Rate it
            </option>
            {Array.from({ length: 10 }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1} / 10
              </option>
            ))}
          </select>
        </label>
        <label>
          Review language{" "}
          <select name="language" defaultValue={mine?.language || "en"}>
            <option value="en">English</option>
            <option value="fr">Français</option>
            <option value="ar">العربية</option>
          </select>
        </label>
      </div>
      <textarea
        dir="auto"
        name="comment"
        aria-label="Write a review"
        maxLength={4000}
        rows={3}
        placeholder="What stuck with you? (optional)"
        defaultValue={mine?.comment || ""}
      />
      <div className="row">
        <label>
          <input type="checkbox" name="spoilers" defaultChecked={mine?.contains_spoilers} /> Contains spoilers
        </label>
        <button className="btn" disabled={busy}>
          {mine ? "Update review" : "Save review"}
        </button>
        <span role="status">{feedback}</span>
      </div>
    </form>
  )
}

function Characters({ path }: { path: string }) {
  const [limit, setLimit] = useState(12)
  const { data, error } = useData(path + "/characters")
  if (!data) return <p role="status">{error || "Loading characters…"}</p>
  if (!data.characters.length) return <p>No character credits yet.</p>
  return (
    <>
      <div className={css.cast}>
        {data.characters.slice(0, limit).map((character: Row) => (
          <article key={character.id}>
            <ImageTile item={character} kind="character" />
            <strong dir="auto">{character.name}</strong>
            {!!character.voice_actors?.length && (
              <small>Voiced by {character.voice_actors.map((a: Row) => a.name).join(", ")}</small>
            )}
            {character.description && (
              <details>
                <summary>About</summary>
                <p>{character.description}</p>
              </details>
            )}
          </article>
        ))}
      </div>
      {data.characters.length > limit && (
        <button className="btn" onClick={() => setLimit(limit + 12)}>
          More characters
        </button>
      )}
    </>
  )
}

function Episodes({ path }: { path: string }) {
  const [season, setSeason] = useState(1)
  const { data, error } = useData(path + "/episodes?season=" + season)
  return (
    <section className={"panel " + css.section}>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          setSeason(Number(new FormData(e.currentTarget).get("season")))
        }}
      >
        <label>
          Season <input name="season" defaultValue={1} type="number" min="0" max="50" required />
        </label>
        <button className="btn">Find episodes</button>
      </form>
      {!data ? (
        <p role="status">{error || "Loading episodes…"}</p>
      ) : data.episodes.length ? (
        data.episodes.map((episode: Row) => (
          <details className={css.episode} key={episode.id}>
            <summary>
              S{episode.season} · E{episode.number ?? "?"} &nbsp; {episode.title}
            </summary>
            <p>{episode.description || "No synopsis available."}</p>
            {episode.sources?.[0]?.url?.startsWith("https://") && (
              <a className={css.source} href={episode.sources[0].url} target="_blank" rel="noreferrer">
                Episode source ↗
              </a>
            )}
          </details>
        ))
      ) : (
        <p>No episodes listed for season {season}.</p>
      )}
    </section>
  )
}

function Availability({ path }: { path: string }) {
  const [country, setCountry] = useState("")
  const { data, error } = useData(country ? path + "/availability?country=" + country : "")
  return (
    <section className={"panel " + css.section}>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          setCountry(String(new FormData(e.currentTarget).get("country")).toUpperCase())
        }}
      >
        <label>
          Country code{" "}
          <input
            name="country"
            minLength={2}
            maxLength={2}
            pattern="[a-zA-Z]{2}"
            placeholder="e.g. TN"
            required
          />
        </label>
        <button className="btn">Check availability</button>
      </form>
      {country &&
        (!data ? (
          <p role="status">{error || "Checking listings…"}</p>
        ) : (
          <>
            <strong>
              {data.country} · {new Date(data.checked_at).toLocaleDateString()}
            </strong>
            <div className="row">
              {data.offers.map((offer: Row) => (
                <span className={css.tag} key={offer.provider_id + offer.type}>
                  {offer.provider} · {offer.type === "flatrate" ? "subscription" : offer.type}
                </span>
              ))}
            </div>
            <p>{data.message}</p>
            <small>
              {data.attribution}{" "}
              {data.watch_link?.startsWith("https://") && (
                <a href={data.watch_link} className={css.source} target="_blank" rel="noreferrer">
                  View listings ↗
                </a>
              )}
            </small>
          </>
        ))}
    </section>
  )
}

function Related({ path }: { path: string }) {
  const { data, error } = useData(path + "/recommendations")
  if (!data) return <p role="status">{error || "Finding similar shows…"}</p>
  if (!data.results.length) return <p>No related shows yet.</p>
  return (
    <div className={css.related}>
      {data.results.map(({ show, reasons }: Row) => (
        <Link href={"/shows/" + encodeURIComponent(show.id)} key={show.id}>
          <ImageTile item={show} />
          <strong>{show.title}</strong>
          <small>{reasons?.[0]}</small>
        </Link>
      ))}
    </div>
  )
}

function AudioLanguages({ show, path }: { show: Row; path: string }) {
  const { data, error } = useData(path + "/characters")
  const languages = new Intl.DisplayNames(["en"], { type: "language" })
  const listed = (show.languages || []).map((code: string) =>
    /^[a-z]{2,3}$/i.test(code) ? languages.of(code) : code,
  )
  const voices = new Set<string>()
  for (const actor of data?.characters.flatMap((c: Row) => c.voice_actors || []) || []) {
    if (actor.language) voices.add(actor.language)
  }
  return (
    <section className={"panel " + css.section}>
      <h2>Audio &amp; dubs</h2>
      <p>Series languages · {listed.join(", ") || "Not listed"}</p>
      {!data ? (
        <p role="status">{error || "Checking voice credits…"}</p>
      ) : voices.size ? (
        <p>Languages in the voice credits · {[...voices].sort().join(", ")}</p>
      ) : (
        <p>No language-specific voice credits are listed yet.</p>
      )}
      <p>Audio tracks vary by service and country. Check the listing before you watch.</p>
    </section>
  )
}

const tabs = ["Reviews", "Characters", "Episodes", "Audio & dubs", "Where to watch", "Similar shows"]

export function ShowDetails({ id, user }: { id: string; user: User }) {
  const path = "/shows/" + encodeURIComponent(id)
  const [revision, refresh] = useState(0)
  const [tab, setTab] = useState(tabs[0])
  const [language, setLanguage] = useState("")
  const { data: show, error } = useData(path)
  const { data: ratings, error: ratingError } = useData(path + "/reviews?spoilers=true", revision)
  function loadReviews() {
    refresh((r) => r + 1)
  }
  if (!show)
    return (
      <p className="panel" role="status">
        {error || "Loading show…"}
      </p>
    )
  const summaries = Object.keys(show.descriptions || {}).filter((lang) => show.descriptions[lang])
  const selected = language || (summaries.includes("en") ? "en" : summaries[0])
  return (
    <div className={css.page}>
      <section className={"panel " + css.hero}>
        <div className={css.poster}>
          <ImageTile item={show} />
        </div>
        <div className={css.info}>
          <div className="row">
            {show.first_air_date && <b>{show.first_air_date.slice(0, 4)}</b>}
            {(show.genres || []).map((genre: string) => (
              <span className={css.tag} key={genre}>
                {genre}
              </span>
            ))}
            {ratings && (
              <b>
                ★ {ratings.average != null ? ratings.average + " / 10" : "Unrated"} · {ratings.rating_count}{" "}
                {ratings.rating_count === 1 ? "rating" : "ratings"}
              </b>
            )}
          </div>
          <h1 dir="auto">{show.title}</h1>
          {show.original_title && show.original_title !== show.title && (
            <strong dir="auto">{show.original_title}</strong>
          )}
          <p dir="auto">{show.descriptions?.[selected] || "No story summary available yet."}</p>
          {summaries.length > 1 && (
            <label>
              Synopsis{" "}
              <select value={selected} onChange={(e) => setLanguage(e.target.value)}>
                {summaries.map((lang) => (
                  <option key={lang} value={lang}>
                    {lang.toUpperCase()}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="row">
            {user ? (
              <WatchlistButton id={id} />
            ) : (
              <Link className="btn" href={"/login?next=/shows/" + encodeURIComponent(id)}>
                Log in to save
              </Link>
            )}
            <Link className="btn pink" href={"/agent?show=" + encodeURIComponent(id)}>
              Ask Nostalgia
            </Link>
            <Link className="btn" href={"/agent?show=" + encodeURIComponent(id) + "&quiz=1"}>
              Quiz me
            </Link>
          </div>
          <div className="row">
            {(show.sources || [])
              .filter((s: Row) => s.url?.startsWith("https://"))
              .map((s: Row) => (
                <a key={s.id} className={css.source} href={s.url} target="_blank" rel="noreferrer">
                  {s.attribution || s.provider} ↗
                </a>
              ))}
          </div>
        </div>
      </section>
      <div className="row" role="group" aria-label="Show information">
        {tabs.map((t) => (
          <button
            key={t}
            className={"btn" + (t === tab ? " pink" : "")}
            aria-pressed={t === tab}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "Reviews" &&
        (!ratings ? (
          <p role="status">{ratingError || "Loading reviews…"}</p>
        ) : (
          <>
            {user ? (
              <Composer path={path} mine={ratings.viewer_review} refresh={loadReviews} />
            ) : (
              <p>
                <Link className={css.source} href={"/login?next=/shows/" + encodeURIComponent(id)}>
                  Log in
                </Link>{" "}
                to leave your rating or review.
              </p>
            )}
            {ratings.reviews.length ? (
              ratings.reviews.map((review: Row) => (
                <SocialCard key={review.id} item={review} user={user} refresh={loadReviews} />
              ))
            ) : (
              <p>No written reviews yet.</p>
            )}
          </>
        ))}
      {tab === "Characters" && <Characters path={path} />}
      {tab === "Episodes" && <Episodes path={path} />}
      {tab === "Audio & dubs" && <AudioLanguages show={show} path={path} />}
      {tab === "Where to watch" && <Availability path={path} />}
      {tab === "Similar shows" && <Related path={path} />}
    </div>
  )
}
