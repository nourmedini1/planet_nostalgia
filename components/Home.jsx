"use client"

import Form from "next/form"
import Link from "next/link"
import { useEffect, useState } from "react"
import { api } from "./client"
import { Community } from "./Community"
import { ShowDetails } from "./ShowDetails"
import "./home.css"

const menu = {
  profile: "Profile",
  posts: "Posts",
  saved: "Saved posts",
  watchlist: "Watchlist",
  reposts: "Reposts",
  artists: "Artists",
  dashboard: "Artist dashboard",
  agent: "Ask Nostalgia",
  random: "Surprise me",
  recommendations: "For you",
}
const privatePages = ["profile", "saved", "watchlist", "reposts", "dashboard", "recommendations"]
const filters = {
  genre: [
    "Genre",
    {
      Adventure: "Adventure",
      "Action & Adventure": "Action & Adventure",
      Animation: "Animation",
      Comedy: "Comedy",
      Drama: "Drama",
      Fantasy: "Fantasy",
      Family: "Family",
      Mystery: "Mystery",
      "Sci-Fi & Fantasy": "Sci-Fi & Fantasy",
    },
  ],
  network: [
    "Network",
    {
      "Cartoon Network": "Cartoon Network",
      "Disney Channel": "Disney Channel",
      Nickelodeon: "Nickelodeon",
      Netflix: "Netflix",
      "TV Tokyo": "TV Tokyo",
    },
  ],
  country: [
    "Country",
    {
      AU: "Australia",
      BR: "Brazil",
      CA: "Canada",
      CN: "China",
      FR: "France",
      DE: "Germany",
      IN: "India",
      IT: "Italy",
      JP: "Japan",
      KR: "South Korea",
      ES: "Spain",
      GB: "United Kingdom",
      US: "United States",
    },
  ],
  language: [
    "Language",
    {
      ar: "Arabic",
      zh: "Chinese",
      en: "English",
      fr: "French",
      de: "German",
      hi: "Hindi",
      it: "Italian",
      ja: "Japanese",
      ko: "Korean",
      pt: "Portuguese",
      es: "Spanish",
    },
  ],
}

function Search({ params }) {
  const expanded = ["year_from", "year_to", "broadcast_country", "min_rating", "adult"].some((k) =>
    params.has(k),
  )
  return (
    <Form action="/library" className="catalog-search" role="search">
      <div className="row">
        <input
          name="q"
          type="search"
          maxLength={3000}
          aria-label="Search a show"
          placeholder="Show or character…"
          defaultValue={params.get("q") || ""}
        />
        <button className="btn">Search</button>
      </div>
      <div className="filters row">
        {Object.entries(filters).map(([key, [label, values]]) => (
          <select key={key} name={key} aria-label={label} defaultValue={params.get(key) || ""}>
            <option value="">{label}</option>
            {Object.entries(values).map(([value, name]) => (
              <option key={value} value={value}>
                {name}
              </option>
            ))}
          </select>
        ))}
        <details open={expanded}>
          <summary>More filters</summary>
          <div className="row">
            <label>
              First aired from{" "}
              <input
                type="number"
                min="1900"
                max="2100"
                name="year_from"
                defaultValue={params.get("year_from") || ""}
              />
            </label>
            <label>
              Through{" "}
              <input
                type="number"
                min="1900"
                max="2100"
                name="year_to"
                defaultValue={params.get("year_to") || ""}
              />
            </label>
            <label>
              Minimum rating{" "}
              <input
                type="number"
                min="1"
                max="10"
                step="0.1"
                name="min_rating"
                defaultValue={params.get("min_rating") || ""}
              />
            </label>
            <label>
              Broadcast country{" "}
              <input
                name="broadcast_country"
                placeholder="US"
                pattern="[A-Za-z]{2}"
                title="Two-letter country code"
                maxLength={2}
                defaultValue={params.get("broadcast_country") || ""}
              />
            </label>
            <label>
              Audience
              <select name="adult" defaultValue={params.get("adult") || ""}>
                <option value="">Any audience</option>
                <option value="false">Exclude adult titles</option>
                <option value="true">Adult titles only</option>
              </select>
            </label>
          </div>
        </details>
        {!!params.size && (
          <Link href="/library" className="plain-link">
            Reset
          </Link>
        )}
      </div>
    </Form>
  )
}

function Poster({ show, eager = false }) {
  const [broken, setBroken] = useState(false)
  const src = show.images?.find(
    (image) => image.kind === "poster" && image.url?.startsWith("https://"),
  )?.url
  if (!src || broken)
    return (
      <span className="poster placeholder" aria-label="No poster available">
        ✻
      </span>
    )
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className="poster"
      src={src}
      alt={show.title + " poster"}
      referrerPolicy="no-referrer"
      loading={eager ? "eager" : "lazy"}
      onError={() => setBroken(true)}
    />
  )
}

function ShowGrid({ rows, remove }) {
  return (
    <div className="poster-grid">
      {rows.map(({ show, reason }) => (
        <article className="show-tile" key={show.id}>
          <Link href={"/shows/" + show.id}>
            <Poster show={show} />
            <span dir="auto">{show.title}</span>
          </Link>
          {reason && <p dir="auto">{reason}</p>}
          {remove && (
            <button
              className="plain-link"
              onClick={() => remove(show.id)}
              aria-label={"Remove " + show.title + " from watchlist"}
            >
              Remove
            </button>
          )}
        </article>
      ))}
    </div>
  )
}

function Featured({ random = false }) {
  const [picked, setPicked] = useState(null)
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    api("/shows/" + (random ? "random" : "of-the-day"), { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setPicked(data)
      })
      .catch(() => {
        if (!controller.signal.aborted) setPicked({})
      })
    return () => controller.abort()
  }, [random, refresh])
  const show = picked?.show
  if (!picked) return <p role="status">Finding a cartoon…</p>
  if (!show) return random ? <Empty /> : null
  const story = show.descriptions?.en || Object.values(show.descriptions || {}).find(Boolean)
  return (
    <section className={"panel spotlight" + (random ? " random-pick" : "")}>
      <Link href={"/shows/" + show.id}>
        <Poster key={show.id} show={show} eager />
      </Link>
      <div>
        <b>
          {random
            ? "Your surprise pick"
            : picked.reason === "anniversary"
              ? "Premiered on this day"
              : "Cartoon of the day"}
        </b>
        <h2 dir="auto">
          <Link href={"/shows/" + show.id}>{show.title}</Link>
        </h2>
        <p>
          {[show.first_air_date?.slice(0, 4), ...(show.genres?.slice(0, 3) ?? [])]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {story && (
          <p className="story" dir="auto">
            {story}
          </p>
        )}
        <div className="row">
          <Link href={"/shows/" + show.id} className="btn">
            View show ↗
          </Link>
          {random ? (
            <button
              className="btn pink"
              onClick={() => {
                setPicked(null)
                setRefresh((n) => n + 1)
              }}
            >
              Try another
            </button>
          ) : (
            <Link className="btn pink" href="/random">
              Surprise me
            </Link>
          )}
        </div>
      </div>
    </section>
  )
}

function Empty({ watchlist = false }) {
  return (
    <div className="panel row">
      {watchlist
        ? "Add a series from its show page to start your watchlist."
        : "No shows found. Try a different title or describe a scene to Nostalgia."}
      <Link className="btn" href={watchlist ? "/library" : "/agent"}>
        {watchlist ? "Browse the library" : "Ask Nostalgia"}
      </Link>
    </div>
  )
}

function Catalog({ page, query }) {
  const home = page === "home"
  const saved = page === "watchlist"
  const params = new URLSearchParams(query)
  const size = home ? 12 : 20
  const [offset, setOffset] = useState(0)
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState(null)
  const [error, setError] = useState("")
  useEffect(() => {
    const controller = new AbortController()
    const options = new URLSearchParams(query)
    options.set("offset", String(offset))
    options.set("limit", String(saved ? size + 1 : size))
    api((saved ? "/me/watchlist?" : "/shows?") + options, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return
        const rows = saved ? data.items : data.results
        setResult({
          rows: rows.slice(0, size),
          more: saved ? rows.length > size : offset + size < data.total,
          total: data.total,
        })
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message)
      })
    return () => controller.abort()
  }, [query, saved, size, offset, revision])

  function refresh(next) {
    setResult(null)
    setError("")
    setOffset(next)
    setRevision((n) => n + 1)
  }
  async function remove(id) {
    try {
      await api("/me/watchlist/" + id, { method: "DELETE" })
      refresh(result.rows.length === 1 ? Math.max(0, offset - size) : offset)
    } catch (err) {
      setError(err.message)
    }
  }
  return (
    <div className="catalog">
      {!saved && <Search params={params} />}
      {home && <Featured />}
      {error && (
        <p role="alert" className="panel row">
          {error}{" "}
          <button className="btn" onClick={() => refresh(offset)}>
            Retry
          </button>
        </p>
      )}
      {!error && !result && <p role="status">Loading shows…</p>}
      {result &&
        (result.rows.length ? (
          <>
            {home ? (
              <div className="row shelf-title">
                <h2>Explore cartoons</h2>
                <Link href="/library" className="plain-link">
                  See all →
                </Link>
              </div>
            ) : (
              !saved && (
                <p className="count" aria-live="polite">
                  Showing {offset + 1}–{offset + result.rows.length} of {result.total} shows
                </p>
              )
            )}
            <ShowGrid rows={result.rows} remove={saved ? remove : undefined} />
            {!home && (
              <div className="row">
                {!!offset && (
                  <button className="btn" onClick={() => refresh(Math.max(0, offset - size))}>
                    ← Previous
                  </button>
                )}
                {result.more && (
                  <button className="btn" onClick={() => refresh(offset + size)}>
                    Next →
                  </button>
                )}
              </div>
            )}
          </>
        ) : (
          !error && <Empty watchlist={saved} />
        ))}
    </div>
  )
}

function Recommendations() {
  const [persona, setPersona] = useState(null)
  const [picks, setPicks] = useState([])
  const [language, setLanguage] = useState("en")
  const [request, setRequest] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    const controller = new AbortController()
    api("/me/persona", { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setPersona((old) => old || data)
      })
      .catch(() => {
        /* New accounts have no persona yet. */
      })
    return () => controller.abort()
  }, [])
  async function generate(kind) {
    setBusy(true)
    setError("")
    try {
      if (kind === "persona")
        setPersona(await api("/me/persona/generate?language=" + language, { method: "POST" }))
      else
        setPicks(
          (
            await api("/me/recommendations", {
              method: "POST",
              body: JSON.stringify({ language, request }),
            })
          ).recommendations,
        )
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="catalog">
      <form
        className="panel preferences"
        onSubmit={(e) => {
          e.preventDefault()
          void generate("picks")
        }}
      >
        <h2>What are you in the mood for?</h2>
        <p>
          Rate a show or add one to your{" "}
          <Link href="/watchlist" className="plain-link">
            watchlist
          </Link>{" "}
          to get personal picks.
        </p>
        <input
          maxLength={500}
          dir="auto"
          aria-label="Request a recommendation"
          placeholder="Something funny for a Saturday morning…"
          value={request}
          onChange={(e) => setRequest(e.target.value)}
        />
        <div className="row">
          <select
            aria-label="Response language"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
          >
            <option value="en">English</option>
            <option value="fr">Français</option>
            <option value="ar">العربية</option>
          </select>
          <button className="btn" disabled={busy}>
            Get recommendations
          </button>
          <button className="btn pink" type="button" disabled={busy} onClick={() => generate("persona")}>
            Reveal my persona
          </button>
        </div>
        {busy && <p role="status">Looking at your favorites…</p>}
        {error && <p role="alert">{error}</p>}
      </form>
      {persona && (
        <section className="panel preferences" dir="auto">
          <h2>{persona.title}</h2>
          <p>{persona.description}</p>
          <b>{persona.favorite_themes.join(" · ")}</b>
          <p>{persona.recommendation_style}</p>
        </section>
      )}
      {picks.length > 0 && (
        <div className="picks">
          <ShowGrid rows={picks} />
        </div>
      )}
    </div>
  )
}

export default function Home({ page = "home", id = "", query = "" }) {
  const [user, setUser] = useState(undefined)
  const [menuOpen, setMenuOpen] = useState(false)
  useEffect(() => {
    let active = true
    api("/auth/me")
      .then(({ user }) => {
        if (active) setUser(user)
      })
      .catch(() => {
        if (active) setUser(null)
      })
    return () => {
      active = false
    }
  }, [])
  const login =
    "/login?next=/" + (page === "home" ? "" : page) + (id ? "/" + encodeURIComponent(id) : "")
  const catalog = ["home", "library", "watchlist"].includes(page)
  const title =
    page === "home"
      ? user
        ? "Welcome back, " + user.display_name + "!"
        : "Welcome!"
      : page === "library"
        ? "Library"
        : menu[page]
  return (
    <div className="planet">
      <header className="planet-bar">
        <Link href="/" className="planet-brand">
          ✻ Planet Nostalgia
        </Link>
        <Link href="/" className="btn">
          Home
        </Link>
        <Link href="/library" className="planet-library">
          Library
        </Link>
        <Link href={user ? "/logout" : login} className="btn">
          {user ? "Log out" : "Log in"}
        </Link>
      </header>
      <div className="planet-body">
        <div className="mobile-links">
          <button
            type="button"
            className="btn"
            aria-expanded={menuOpen}
            aria-controls="planet-menu"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {menuOpen ? "Close menu" : "☰ Menu"}
          </button>
          <Link href="/posts" className="btn">
            Posts
          </Link>
          <Link href="/agent" className="btn pink">
            Ask Nostalgia
          </Link>
        </div>
        <nav
          id="planet-menu"
          className={"planet-side" + (menuOpen ? " is-open" : "")}
          aria-label="Planet Nostalgia"
        >
          {Object.entries(menu).map(([key, label]) => (
            <Link
              className={
                "btn" +
                (key === "agent" ? " pink" : "") +
                (["agent", "posts"].includes(key) ? " quick-link" : "")
              }
              aria-current={page === key ? "page" : undefined}
              key={key}
              href={user === null && privatePages.includes(key) ? "/login?next=/" + key : "/" + key}
            >
              {label}
            </Link>
          ))}
        </nav>
        <main className="planet-main">
          {title && <h1>{title}</h1>}
          {user === undefined ? (
            <p role="status">Loading…</p>
          ) : privatePages.includes(page) && !user ? (
            <div className="panel row">
              Log in to see this page.
              <Link className="btn" href={login}>
                Log in
              </Link>
            </div>
          ) : catalog ? (
            <Catalog key={query} page={page} query={query} />
          ) : page === "random" ? (
            <Featured random />
          ) : page === "recommendations" ? (
            <Recommendations />
          ) : page === "shows" ? (
            <ShowDetails key={id} id={id} user={user} />
          ) : (
            <Community key={page + id} page={page} user={user} id={id} />
          )}
          <footer className="planet-footer">
            Series data from{" "}
            <a href="https://www.tvmaze.com" target="_blank" rel="noreferrer">
              TVmaze
            </a>{" "}
            and{" "}
            <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer">
              TMDB
            </a>
            . This product uses the TMDB API but is not endorsed or certified by TMDB.
          </footer>
        </main>
      </div>
    </div>
  )
}
