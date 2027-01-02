"use client"

import { useEffect, useState, type FormEvent } from "react"
import Link from "next/link"
import { api } from "../../components/client"
import { RetroNav } from "../../components/RetroNav"
import s from "../login/account.module.css"
import styles from "./payment.module.css"

const plans = [
  { id: "monthly", name: "Creator Monthly", price: "$4.99" },
  { id: "yearly", name: "Studio Yearly", price: "$39.99" },
]
type Member = { display_name: string; role: string; artist_pass_plan: string | null }

export function ArtistPass({ next }: { next: string }) {
  const [user, setUser] = useState<Member | null>()
  const [plan, setPlan] = useState("monthly")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const login = "/login?next=/payment"
  const destination = next === "/" && user?.role === "artist" ? "/works" : next

  useEffect(() => {
    let active = true
    api("/auth/me")
      .then(({ user }) => {
        if (active) {
          setUser(user)
          if (user.artist_pass_plan) setPlan(user.artist_pass_plan)
        }
      })
      .catch(() => {
        if (active) setUser(null)
      })
    return () => {
      active = false
    }
  }, [])

  async function activate(event: FormEvent) {
    event.preventDefault()
    if (!user || busy) return
    setBusy(true)
    setError("")
    try {
      const result = await api("/auth/artist/activate", { method: "POST", body: JSON.stringify({ plan }) })
      setUser(result.user)
      setSaved(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not activate your Artist Pass.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={s.page}>
      <RetroNav user={user} login={login} />
      <main className={styles.pass}>
        <section className={s.card + " " + styles.summary}>
          <span className={styles.badge}>DEMO · No real charges</span>
          <h1>Artist Pass</h1>
          <p>Publish fan art, keep drafts private and see how your gallery is doing.</p>
          <p>
            Both plans unlock the same free artist tools. Prices are examples for this school project. There’s
            no billing or renewal.
          </p>
        </section>
        <form className={s.card} onSubmit={activate}>
          <h2>Choose a demo plan</h2>
          {plans.map(({ id, name, price }) => (
            <label key={id} className={styles.option}>
              <input
                type="radio"
                name="plan"
                value={id}
                checked={plan === id}
                disabled={busy}
                onChange={() => {
                  setPlan(id)
                  setSaved(false)
                  setError("")
                }}
              />
              <span>{name}</span>
              <span>{price}</span>
            </label>
          ))}
          {error && (
            <p role="alert" className={s.alert}>
              {error}
            </p>
          )}
          {user === undefined ? (
            <p>Checking your account…</p>
          ) : !user ? (
            <Link href={login} className={s.button}>
              Log in to activate
            </Link>
          ) : user.artist_pass_plan === plan ? (
            <>
              <p className={s.notice} role="status">
                {saved ? "Demo plan saved!" : "Your active demo plan"}
              </p>
              <Link className={s.button} href={destination}>
                {destination === "/works" ? "Open my works" : "Continue"}
              </Link>
            </>
          ) : (
            <button disabled={busy} className={s.button}>
              {busy ? "Saving…" : user.role === "artist" ? "Save demo plan" : "Activate free artist account"}
            </button>
          )}
          {user?.artist_pass_plan !== plan && (
            <Link className={s.switch} href={destination}>
              Skip for now
            </Link>
          )}
          {user?.role === "artist" && (
            <Link className={s.switch} href="/dashboard">
              Artist dashboard
            </Link>
          )}
        </form>
      </main>
    </div>
  )
}
