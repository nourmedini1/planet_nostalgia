"use client"

import { use, useState, type FormEvent } from "react"
import Link from "next/link"
import { api } from "../../components/client"
import s from "./account.module.css"

export default function Login({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string; next?: string }>
}) {
  const { mode, next } = use(searchParams)
  const register = mode === "register"
  const destination =
    typeof next === "string" && /^\/[a-z0-9/_-]*$/i.test(next) && !next.startsWith("//") ? next : "/"
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const fields = Object.fromEntries(new FormData(e.currentTarget))
    setError("")
    setBusy(true)
    try {
      await api(register ? "/auth/register" : "/auth/login", {
        method: "POST",
        body: JSON.stringify(fields),
      })
      window.location.replace(destination)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Please try again.")
      setBusy(false)
    }
  }

  return (
    <div className={s.page}>
      <header className={s.header}>
        <Link href="/">✻ Planet Nostalgia</Link>
        <Link href="/library">Library</Link>
        <Link className={s.button} href="/agent">
          Ask Nostalgia
        </Link>
      </header>
      <main className={s.login}>
        <h1>{register ? "Join the club!" : "Welcome back!"}</h1>
        <form key={mode} className={s.card} onSubmit={submit}>
          {register && (
            <label>
              Display name
              <input name="display_name" autoComplete="nickname" minLength={2} maxLength={40} required />
            </label>
          )}
          <label>
            Email
            <input name="email" type="email" autoComplete="email" required maxLength={254} />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              minLength={register ? 10 : 1}
              maxLength={128}
              autoComplete={register ? "new-password" : "current-password"}
              required
            />
          </label>
          {register && (
            <>
              <small>Use at least 10 characters with uppercase, lowercase and a number.</small>
              <label>
                Account type
                <select name="role" defaultValue="fan">
                  <option value="fan">Fan</option>
                  <option value="artist">Artist</option>
                </select>
              </label>
            </>
          )}
          {error && (
            <p role="alert" className={s.alert}>
              {error}
            </p>
          )}
          <button disabled={busy} className={s.button}>
            {busy ? "One moment…" : register ? "Create account" : "Log in"}
          </button>
          <Link
            className={s.switch}
            href={{
              pathname: "/login",
              query: { mode: register ? "login" : "register", next: destination },
            }}
            onClick={() => setError("")}
          >
            {register ? "Already a member? Log in" : "New here? Create an account"}
          </Link>
        </form>
      </main>
    </div>
  )
}
