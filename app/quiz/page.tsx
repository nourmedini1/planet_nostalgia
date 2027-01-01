"use client"

import { useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import Home from "@/components/Home"
import { api } from "@/components/client"
import css from "../persona/persona.module.css"

const questions = [
  ["color", "What’s your favorite color?", "Electric orange, neon purple…"],
  ["hobby", "What do you like to do for fun?", "Reading comics, inventing gadgets…"],
  ["snack", "What’s your favorite food?", "Pizza bagels, strawberry ice cream…"],
]

export default function PersonaQuiz() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    const answers = Object.fromEntries(questions.map(([name]) => [name, String(form.get(name) ?? "").trim()]))
    if (Object.values(answers).some((answer) => !answer)) {
      setError("Answer all three questions to find your character.")
      return
    }
    setBusy(true)
    setError("")
    try {
      await api("/sessions", { method: "POST" })
      const match = await api<{ id: string }>("/persona/match", {
        method: "POST",
        body: JSON.stringify(answers),
      })
      router.push("/persona?match=" + encodeURIComponent(match.id))
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Home page="quiz">
      <div className={css.wrap}>
        <h1>Find your Nostalgia Persona</h1>
        <form className={css.quiz} onSubmit={generate}>
          {questions.map(([name, label, hint]) => (
            <label key={name}>
              {label}
              <input name={name} dir="auto" placeholder={hint} maxLength={100} required readOnly={busy} />
            </label>
          ))}
          {error && (
            <p className={css.error} role="alert">
              {error}
            </p>
          )}
          <button className={"btn " + css.generate} disabled={busy}>
            {busy ? "Finding your match…" : "Generate"}
          </button>
        </form>
        <div className={css.links}>
          <Link href="/persona">My saved persona</Link>
          <Link href="/agent?quiz=1">Play a cartoon trivia quiz instead →</Link>
        </div>
      </div>
    </Home>
  )
}
