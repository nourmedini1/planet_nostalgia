"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { api } from "../../components/client"
import s from "../login/account.module.css"

const links = [
  ["Posts", "/posts"],
  ["Saved posts", "/saved"],
  ["Watchlist", "/watchlist"],
  ["Reposts", "/reposts"],
  ["Artists", "/artists"],
  ["Ask Nostalgia", "/agent"],
  ["Random cartoon", "/random"],
  ["For you", "/recommendations"],
]

export default function Profile() {
  const [user, setUser] = useState(null)
  const [photo, setPhoto] = useState("")
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")

  useEffect(() => {
    let here = true
    api("/auth/me")
      .then(({ user }) => {
        if (here) {
          setUser(user)
          setPhoto(user.avatar_url || "")
        }
      })
      .catch((err) => {
        if (here) setError(err.message)
      })
    return () => {
      here = false
    }
  }, [])

  async function request(action) {
    if (busy) return
    setNotice("")
    setError("")
    setBusy(true)
    try {
      await action()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function upload(e) {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ""
    await request(async () => {
      const data = new FormData()
      data.set("file", file)
      const { url } = await api("/uploads", { method: "POST", body: data })
      setPhoto(url)
      setNotice("Photo ready. Save your profile to use it.")
    })
  }

  function save(event, path, method, message) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = Object.fromEntries(new FormData(form))
    if (path === "profile") fields.avatar_url = photo.trim() || null
    if (
      method === "DELETE" &&
      !window.confirm(
        "Permanently delete your account, posts, artwork, reviews, comments and chat history?",
      )
    )
      return
    request(async () => {
      const result = await api("/auth/" + path, { method, body: JSON.stringify(fields) })
      if (method === "DELETE") return window.location.replace("/")
      if (result.user) setUser(result.user)
      if (path !== "profile") {
        form.reset()
        form.closest("details")?.removeAttribute("open")
      }
      setNotice(message)
    })
  }

  return (
    <div className={s.page}>
      <header className={s.header}>
        <Link href="/">✻ Planet Nostalgia</Link>
        <Link href="/library">Library</Link>
        <Link className={s.button} href={user ? "/logout" : "/login?next=/profile"}>
          {user ? "Log out" : "Log in"}
        </Link>
      </header>
      <div className={s.body}>
        <nav className={s.side} aria-label="Your library">
          {links.map(([title, path]) => (
            <Link className={s.button} href={path} key={path}>
              {title}
            </Link>
          ))}
          {user?.role === "artist" && (
            <Link className={s.button} href="/dashboard">
              Dashboard
            </Link>
          )}
        </nav>
        <main className={s.main}>
          <h1>My profile</h1>
          {error && (
            <p className={s.alert} role="alert">
              {error}
            </p>
          )}
          {notice && (
            <p className={s.notice} role="status">
              {notice}
            </p>
          )}
          {!user ? (
            error ? (
              <Link className={s.button} href="/login?next=/profile">
                Log in to manage your profile
              </Link>
            ) : (
              <p>Loading profile…</p>
            )
          ) : (
            <>
              <section className={s.profile}>
                <form className={s.card} onSubmit={(e) => save(e, "profile", "PATCH", "Profile saved.")}>
                  <label>
                    Display name
                    <input
                      name="display_name"
                      required
                      minLength={2}
                      maxLength={40}
                      defaultValue={user.display_name}
                    />
                  </label>
                  <label>
                    Bio
                    <textarea name="bio" rows={3} maxLength={500} defaultValue={user.bio} />
                  </label>
                  <label>
                    Profile image link
                    <input
                      value={photo}
                      onChange={(e) => setPhoto(e.target.value)}
                      placeholder="https://…"
                      maxLength={2048}
                    />
                  </label>
                  <button className={s.button} disabled={busy}>
                    Save profile
                  </button>
                </form>
                <div className={s.photo}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={/^(https?:\/\/|\/api\/v1\/uploads\/)/.test(photo) ? photo : "/5423321.png"}
                    alt="Profile preview"
                    referrerPolicy="no-referrer"
                    className={s.avatar}
                    onError={(e) => {
                      if (!e.currentTarget.src.endsWith("/5423321.png"))
                        e.currentTarget.src = "/5423321.png"
                    }}
                  />
                  <label className={s.button}>
                    Upload photo
                    <input
                      className={s.file}
                      disabled={busy}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={upload}
                    />
                  </label>
                  <small>JPEG, PNG or WebP up to 5 MB</small>
                  {photo && (
                    <button className={s.remove} disabled={busy} onClick={() => setPhoto("")}>
                      Remove photo
                    </button>
                  )}
                </div>
              </section>
              {user.role === "fan" && (
                <form
                  onSubmit={(e) => save(e, "artist/activate", "POST", "Your artist dashboard is ready.")}
                >
                  <button className={s.button} disabled={busy}>
                    Activate artist profile
                  </button>
                </form>
              )}
              <details>
                <summary>Change email · {user.email}</summary>
                <form onSubmit={(e) => save(e, "email", "PUT", "Email updated.")}>
                  <label>
                    New email
                    <input required type="email" name="email" autoComplete="email" maxLength={254} />
                  </label>
                  <CurrentPassword />
                  <button className={s.button} disabled={busy}>
                    Update email
                  </button>
                </form>
              </details>
              <details>
                <summary>Change password</summary>
                <form
                  onSubmit={(e) =>
                    save(e, "password", "PUT", "Password updated. Other sessions have been signed out.")
                  }
                >
                  <CurrentPassword />
                  <label>
                    New password
                    <input
                      type="password"
                      minLength={10}
                      maxLength={128}
                      required
                      autoComplete="new-password"
                      name="new_password"
                    />
                  </label>
                  <small>Use at least 10 characters with uppercase, lowercase and a number.</small>
                  <button className={s.button} disabled={busy}>
                    Update password
                  </button>
                </form>
              </details>
              <details>
                <summary>Delete account</summary>
                <form onSubmit={(e) => save(e, "me", "DELETE")}>
                  <p>
                    This permanently removes your profile, posts, artwork, comments, reviews, saved items
                    and chat history.
                  </p>
                  <CurrentPassword />
                  <button className={s.button + " " + s.danger} disabled={busy}>
                    Delete my account
                  </button>
                </form>
              </details>
            </>
          )}
        </main>
      </div>
    </div>
  )
}

function CurrentPassword() {
  return (
    <label>
      Current password
      <input
        required
        type="password"
        name="current_password"
        autoComplete="current-password"
        maxLength={128}
      />
    </label>
  )
}
