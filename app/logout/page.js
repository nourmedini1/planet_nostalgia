"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { api } from "../../components/client"
import { Lottie } from "lottie-react"
import stars from "../../components/stars.json"
import snoopy from "../../components/snoopy.json"

const css = `

  body { margin: 0; }
  .logged-out {
    color-scheme: light;
    --mx: 50%;
    --my: 40%;
    color-scheme: light;
    position: relative;
    overflow: hidden;
    box-sizing: border-box;
    min-height: 100vh;
    padding: 16px 28px;
    background-color: #fbf6e0;
    background-image:
      radial-gradient(circle at var(--mx) var(--my), #ffa6aa38 0%, #e814be18 15%, transparent 30%),
      radial-gradient(#e814be33 1.25px, transparent 1.25px);
    background-size: 100% 100%, 22px 22px;
    background-position:
      0 0,
      calc((var(--mx) - 50%) * -0.25) calc((var(--my) - 50%) * -0.25);
    transition: background-position 0.18s ease-out;
    color: #111;
    font-family: 'Mystery Quest', cursive;
  }
  @media (prefers-reduced-motion: reduce) {
    .logged-out {
      --mx: 50%;
      --my: 40%;
      transition: none;
    }
  }
  .logged-out button, .logged-out input, .btn { font-family: inherit; font-size: 1.05rem; }
  .btn {
    display: inline-block;
    text-align: center;
    text-decoration: none;
    color: #111;
    background: #fdee8c;
    border: 3px solid #222;
    border-radius: 12px;
    padding: 8px 18px;
    box-shadow: 4px 4px 0 #222;
    cursor: pointer;
    transition: transform .25s ease, box-shadow .25s ease, background .25s ease;
  }
  .btn:hover { transform: translateY(-3px); box-shadow: 4px 7px 0 #222; }
  .btn:active { transform: translate(4px, 4px); box-shadow: none; }
  .bar {
    position: relative;
    z-index: 2;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 24px;
    background: #34358a;
    color: #fff;
    border: 3px solid #222;
    border-radius: 14px;
    padding: 8px 14px;
  }
  .push { margin-left: auto; color: #fdee8c; text-decoration: none; }
  .spin { display: inline-block; animation: spin 16s linear infinite; }
  .center {
    position: relative;
    z-index: 2;
    max-width: 720px;
    margin: 36px auto 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 28px;
  }
  .search-wrap {
    position: relative;
    width: 100%;
    max-width: 520px;
  }
  .search-icon {
    position: absolute;
    left: 16px;
    top: 50%;
    transform: translateY(-50%);
    color: #34358a;
    pointer-events: none;
  }
  .search-input {
    box-sizing: border-box;
    width: 100%;
    padding: 12px 20px 12px 44px;
    background: #d9d9d9;
    color: #111;
    border: 2.5px solid #222;
    border-radius: 30px;
    font: inherit;
    transition: transform .25s ease, background .25s ease;
  }
  .search-input::placeholder { color: #555; }
  .search-input:focus {
    outline: none;
    transform: translateY(-2px);
    background: #fff0f6;
  }
  .cloud-box {
    max-width: 500px;
    padding: 46px 44px;
    background: #fbf6e0;
    border: 4px solid #24267a;
    border-radius: 999px;
    box-shadow: 0 0 0 6px #fbf6e0, 0 0 0 10px #24267a;
    text-align: center;
    animation: gentleFloat 5s ease-in-out infinite;
  }
  .cloud-box p {
    margin: 0;
    font-size: 1.55rem;
    line-height: 1.35;
    color: #24267a;
  }
  .note {
    margin: 0;
    font-size: 1rem;
    color: #34358a;
  }
  .side-lottie {
    position: fixed;
    bottom: 20px;
    z-index: 1;
    width: 170px;
    pointer-events: none;
    animation: gentleFloat 5s ease-in-out infinite;
  }
  .side-lottie.left { left: 24px; }
  .side-lottie.right { right: 24px; transform: scaleX(-1); }
  @media (max-width: 768px) {
    .side-lottie { display: none; }
  }
  @keyframes gentleFloat { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-7px); } }
  @keyframes spin { to { rotate: 360deg; } }
  .snoopy-walker {
    position: fixed;
    bottom: 8px;
    left: 0;
    width: 110px;
    z-index: 2;
    pointer-events: none;
    animation: snoopyWalk 10s linear infinite;
  }
  @keyframes snoopyWalk {
    0% {
      transform: translateX(-110px) scaleX(1);
    }
    48% {
      transform: translateX(100vw) scaleX(1);
    }
    50% {
      transform: translateX(100vw) scaleX(-1);
    }
    98% {
      transform: translateX(-110px) scaleX(-1);
    }
    100% {
      transform: translateX(-110px) scaleX(1);
    }
  }


  .logged-out {
    color: #2b1b5a;
    font-family: Fredoka, sans-serif;
    background-color: #fbf5e0;
    background-image:
      radial-gradient(circle at var(--mx) var(--my), #ff7eb638 0%, transparent 30%),
      radial-gradient(#f3dfa0 18%, transparent 20%);
    background-size: 100% 100%, 28px 28px;
  }
  .logged-out button, .logged-out input { font-family: Fredoka, sans-serif; }
  .bar, .btn, .search-input, .cloud-box { border: 3px solid #2b1b5a; box-shadow: 5px 5px 0 #2b1b5a; }
  .bar { background: #2e3085; border-radius: 22px; }
  .bar, .push, .logged-out .btn { font-family: Chewy, cursive; font-size: 1.25rem; }
  .btn { background: #ffe45c; color: #2b1b5a; border-radius: 16px; }
  .btn:hover { background: #ff7eb6; transform: translate(-2px, -3px) rotate(-3deg); box-shadow: 7px 8px 0 #2b1b5a; }
  .search-input { background: #fff; }
  .cloud-box { background: #3ed6c4; }
  .cloud-box p { font-family: Chewy, cursive; color: #2b1b5a; }
`

export default function LoggedOut() {
  const router = useRouter()
  const [signedOut, setSignedOut] = useState(false)
  const [busy, setBusy] = useState(false)
  async function logout() {
    setBusy(true)
    setStatus("")
    try {
      await api("/auth/logout", { method: "POST" })
      setSignedOut(true)
    } catch (error) {
      setStatus(error.message)
    } finally {
      setBusy(false)
    }
  }

  const [query, setQuery] = useState("")
  const [status, setStatus] = useState("")
  const [pointer, setPointer] = useState({ x: 50, y: 40 })

  function handleSearch(e) {
    e.preventDefault()
    if (!query.trim()) {
      setStatus("Type a cartoon title to search!")
      return
    }
    router.push("/library?q=" + encodeURIComponent(query.trim()))
  }

  function handleMouseMove(e) {
    const rect = e.currentTarget.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const x = Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100))
    const y = Math.min(100, Math.max(0, ((e.clientY - rect.top) / rect.height) * 100))
    setPointer({ x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) })
  }

  return (
    <div
      className="logged-out"
      onMouseMove={handleMouseMove}
      style={{ "--mx": `${pointer.x}%`, "--my": `${pointer.y}%` }}
    >
      <style>{css}</style>

      <header className="bar">
        <Link href="/">
          <span className="spin">✻</span> Planet Nostalgia
        </Link>
        <Link href="/library" className="push">
          Library
        </Link>
        {signedOut ? (
          <Link href="/login" className="btn">
            Log in
          </Link>
        ) : (
          <Link href="/" className="btn">
            Home
          </Link>
        )}
      </header>

      <main className="center">
        {!signedOut ? (
          <>
            <h1>Log out of Planet Nostalgia?</h1>
            <button type="button" className="btn" disabled={busy} onClick={logout}>
              {busy ? "Logging out…" : "Log out"}
            </button>
            <Link href="/">Stay signed in</Link>
          </>
        ) : (
          <>
            <h1>You’re logged out.</h1>
            <form className="search-wrap" onSubmit={handleSearch}>
              <span className="search-icon" aria-hidden="true">
                🔍
              </span>
              <input
                type="text"
                className="search-input"
                aria-label="Search cartoons"
                placeholder="Find a cartoon…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </form>

            <section className="cloud-box" aria-label="About Planet Nostalgia">
              <p>
                Your time machine for classic cartoons. Post your retro art, debate your favorite
                episodes, and connect with fellow animation fans.
              </p>
            </section>
          </>
        )}

        {status && (
          <p className="note" aria-live="polite">
            {status}
          </p>
        )}
      </main>

      <div className="side-lottie left" aria-hidden="true">
        <Lottie src={stars} loop autoplay style={{ width: "100%" }} />
      </div>

      <div className="side-lottie right" aria-hidden="true">
        <Lottie src={stars} loop autoplay style={{ width: "100%" }} />
      </div>

      <div className="snoopy-walker" aria-hidden="true">
        <Lottie src={snoopy} loop autoplay style={{ width: "100%" }} />
      </div>
    </div>
  )
}
