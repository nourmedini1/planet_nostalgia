"use client"

import { useState, type FormEvent } from "react"
import Link from "next/link"
import { api } from "../../components/client"
import { RetroNav } from "../../components/RetroNav"
import s from "./account.module.css"

export function AccountForm({ register, next }: { register: boolean; next: string }) {
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [visible, setVisible] = useState(false)
  const query = next === "/" ? "" : "?next=" + encodeURIComponent(next)

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const action = (e.nativeEvent as SubmitEvent).submitter
    const fields = Object.fromEntries(new FormData(e.currentTarget))
    if (register)
      fields.role = action instanceof HTMLButtonElement && action.value === "artist" ? "artist" : "fan"
    setError("")
    setBusy(true)
    try {
      await api(register ? "/auth/register" : "/auth/login", {
        method: "POST",
        body: JSON.stringify(fields),
      })
      const offerPass = fields.role === "artist" && next !== "/payment"
      window.location.replace(offerPass ? "/payment" + query : next)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Please try again.")
      setBusy(false)
    }
  }

  return (
    <div className={s.page}>
      <RetroNav mode={register ? "signup" : "login"} login={"/login" + query} next={next} />
      <main className={s.login}>
        <form method="post" className={s.card} onSubmit={submit}>
          <h1>{register ? "Sign up" : "Welcome back!"}</h1>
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
          <div>
            <label htmlFor="password">Password</label>
            <div className={s.password}>
              <input
                id="password"
                name="password"
                type={visible ? "text" : "password"}
                minLength={register ? 10 : 1}
                maxLength={128}
                autoComplete={register ? "new-password" : "current-password"}
                required
              />
              <button
                type="button"
                onClick={() => setVisible(!visible)}
                aria-label={visible ? "Hide password" : "Show password"}
              >
                {visible ? "Hide" : "Show"}
              </button>
            </div>
          </div>
          {register && <small>Use at least 10 characters with uppercase, lowercase and a number.</small>}
          {error && (
            <p role="alert" className={s.alert}>
              {error}
            </p>
          )}
          {register ? (
            <>
              <div className={s.actions}>
                <button disabled={busy} className={s.button} value="fan">
                  Sign up as a fan
                </button>
                <button disabled={busy} className={s.button} value="artist">
                  Sign up as an artist
                </button>
              </div>
              <small className={s.hint}>
                Both accounts are free. Artists can also publish their artwork.
              </small>
            </>
          ) : (
            <button disabled={busy} className={s.button}>
              {busy ? "One moment…" : "Log in"}
            </button>
          )}
          <Link className={s.switch} href={(register ? "/login" : "/signup") + query}>
            {register ? "Already a member? Log in" : "New here? Create an account"}
          </Link>
        </form>
      </main>
    </div>
  )
}
