"use client"

import Link from "next/link"
import { Fragment, useEffect, useRef, useState } from "react"
import { api } from "../../components/client"
import { Challenge, Turn, type Message, type Quiz } from "./Cards"
import { recoverStream, runError, running, showPrompt, visibleTurns, type Run } from "./stream"
import Television from "./Television"
import s from "./chat.module.css"

type ChatInfo = { id: string; title: string }
type Activity = { id: string; kind: string; status: string }
type History = {
  messages: Message[]
  latest_run?: Run
  quizzes: Quiz[]
  activities: Activity[]
}
const progress: Record<string, string> = {
  planning: "Reading your message…",
  searching: "Looking for a match…",
  availability: "Checking where you can watch…",
  quiz: "Preparing your quiz…",
  verifying: "Checking the answer…",
}
const prompts = [
  ["Find a cartoon", "I remember a teenage robot who wanted to fit in at school. What was that show?"],
  ["Suggest a show", "What should I watch if I love the mysteries in Gravity Falls?"],
  ["Quiz me", "Give me a spoiler-light quiz about SpongeBob."],
]
const list = () => api<{ conversations: ChatInfo[] }>("/conversations").then((r) => r.conversations)
const post = <T,>(path: string, data?: object) =>
  api<T>(path, { method: "POST", body: data && JSON.stringify(data) })

export default function Chat() {
  const [chats, setChats] = useState<ChatInfo[]>([])
  const [cid, setCid] = useState("")
  const [messages, setMessages] = useState<Message[]>([])
  const [text, setText] = useState("")
  const [runId, setRunId] = useState("")
  const [status, setStatus] = useState("")
  const [partial, setPartial] = useState("")
  const [error, setError] = useState("")
  const [quizzes, setQuizzes] = useState<Quiz[]>([])
  const [paused, setPaused] = useState<Activity[]>([])
  const [ready, setReady] = useState(false)
  const [pending, setPending] = useState(false)
  const [guest, setGuest] = useState(true)
  const [showHistory, setShowHistory] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const bottom = useRef<HTMLDivElement>(null)
  const latestChoices = useRef<HTMLDivElement>(null)
  const generation = useRef(0)
  const events = useRef<EventSource | null>(null)
  const session = useRef<Promise<{ mode: string }> | null>(null)

  function detach() {
    events.current?.close()
    setRunId("")
    setStatus("")
    setPartial("")
    setPending(false)
    setError("")
    return ++generation.current
  }

  function remember(id: string) {
    setCid(id)
    try {
      localStorage.setItem("planet-chat", id)
    } catch {
      /* Private browsing. */
    }
  }

  async function load(id: string, turn: number) {
    const data = await api<History>("/conversations/" + id)
    if (turn !== generation.current) return
    setMessages(visibleTurns(data.messages))
    setQuizzes(data.quizzes)
    setPaused(data.activities.filter((a) => a.status === "paused" && a.kind !== "quiz"))
    setPartial("")
    if (running(data.latest_run)) listen(id, data.latest_run!.id, turn)
    else {
      setStatus("")
      setRunId("")
      setError(runError(data.latest_run))
    }
  }

  async function open(id = "") {
    const turn = detach()
    setShowHistory(false)
    remember(id)
    setText("")
    setMessages([])
    setQuizzes([])
    setPaused([])
    if (!id) return
    setPending(true)
    try {
      await load(id, turn)
    } catch {
      if (turn === generation.current) setError("I couldn’t open this chat. Try again.")
    } finally {
      if (turn === generation.current) setPending(false)
    }
  }

  useEffect(() => {
    let here = true
    const active = generation
    // React may mount twice in development. A second guest session would lose the first one's history.
    session.current ??= post("/sessions")
    ;(async () => {
      const current = await session.current!
      if (!here) return
      const conversations = await list()
      if (!here) return
      setGuest(current.mode !== "account")
      setChats(conversations)
      let saved
      try {
        saved = localStorage.getItem("planet-chat")
      } catch {
        /* Storage is optional. */
      }
      const params = new URLSearchParams(window.location.search)
      if (params.has("show") || params.get("quiz") === "1") {
        try {
          const prompt = await showPrompt(params, api)
          if (!here) return
          setText((draft) => draft || prompt)
          // A reload after sending should reconnect to this conversation.
          window.history.replaceState(null, "", "/agent")
        } catch {
          if (here) setError("I couldn’t find that cartoon. Type the title to ask about it.")
        }
      } else if (saved && conversations.some((c) => c.id === saved)) await open(saved)
      if (here) setReady(true)
    })().catch(() => {
      if (here) setError("I couldn’t connect to your conversations.")
    })
    return () => {
      here = false
      active.current++
      events.current?.close()
    }
    // This only bootstraps the session. Subsequent chat selection is explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const last = messages.at(-1)
  const canChoose = ready && !pending && !runId && !quizzes.some((q) => q.status === "active")
  useEffect(() => {
    // Choice buttons mount after the saved reply loads. Keep them above the composer,
    // even when a chat has several paused activities below the question.
    const target = latestChoices.current ?? bottom.current
    target?.scrollIntoView({ block: "nearest" })
  }, [messages, partial, status, quizzes, canChoose])

  function listen(id: string, rid: string, turn: number, after = 0) {
    events.current?.close()
    const stream = new EventSource("/api/v1/runs/" + rid + "/events?after=" + after)
    events.current = stream
    setRunId(rid)
    setStatus("Following your clues…")
    let cursor = after
    const current = () => turn === generation.current && stream === events.current
    const finish = async () => {
      if (!current()) return
      stream.close()
      events.current = null
      setStatus("")
      setRunId("")
      setPending(true)
      try {
        await load(id, turn)
        const items = await list()
        if (generation.current === turn) setChats(items)
      } catch {
        if (generation.current === turn)
          setError("I couldn’t reload your chat. Reopen it to see the saved answer.")
      } finally {
        if (generation.current === turn) setPending(false)
      }
    }
    for (const kind of [
      "started",
      "progress",
      "tool_result",
      "delta",
      "message",
      "completed",
      "failed",
      "interrupted",
      "paused",
      "cancelled",
    ]) {
      stream.addEventListener(kind, (event) => {
        if (!current()) return
        const { seq, data } = JSON.parse((event as MessageEvent).data)
        if (seq <= cursor) return
        cursor = seq
        if (kind === "delta") setPartial((old) => old + data.text)
        else if (kind === "message") setPartial(data.text)
        else if (kind === "progress") setStatus(progress[data.status] || "Checking the details…")
        else if (kind === "started" || kind === "tool_result") setStatus("Following your clues…")
        else void finish()
      })
    }
    stream.onerror = async () => {
      if (!current()) return
      setStatus("Reconnecting to your answer…")
      try {
        const run = await recoverStream(id, rid, api)
        if (!current()) return
        if (!run.reconnect) return void finish()
      } catch {
        /* An offline browser can reconnect with the last event ID. */
      }
      if (current() && stream.readyState === EventSource.CLOSED) {
        setTimeout(() => {
          if (current()) listen(id, rid, turn, cursor)
        }, 2000)
      }
    }
  }

  async function send(value: string, resume?: string, replyTo?: string) {
    value = value.trim()
    if (!ready || pending || !value) return
    const turn = detach()
    setPending(true)
    setStatus("Sending…")
    setText("")
    setMessages((old) => [...old, { id: "draft-" + turn, role: "user", content: value }])
    let id = cid
    try {
      if (!id) {
        const chat = await post<ChatInfo>("/conversations", { title: value.slice(0, 65) })
        if (turn !== generation.current) return
        id = chat.id
        remember(id)
        setChats((old) => [chat, ...old])
      }
      const run = await post<Run>("/conversations/" + id + "/messages", {
        text: value,
        resume_activity_id: resume,
        reply_to: replyTo,
      })
      if (turn === generation.current) listen(id, run.id, turn)
    } catch (e) {
      if (turn !== generation.current) return
      if (replyTo && e instanceof Error && "status" in e && e.status === 409) {
        await load(id, turn).catch(() =>
          setError("This question changed. Reopen the chat to see the latest reply."),
        )
        return
      }
      setStatus("")
      setError("I couldn’t confirm that message. Please check your chat before sending it again.")
      if (!id) {
        setMessages([])
        setText(value)
        return
      }
      try {
        const state = await api<History>("/conversations/" + id)
        if (turn !== generation.current) return
        setMessages(visibleTurns(state.messages))
        const last = state.messages.filter((m) => m.role === "user").at(-1)
        if (last?.content === value && state.latest_run) {
          setError(runError(state.latest_run))
          await load(id, turn)
        } else setText(value)
      } catch {
        /* Keep the warning, never retry the POST. */
      }
    } finally {
      if (turn === generation.current) setPending(false)
    }
  }

  async function stop() {
    const turn = generation.current
    setPending(true)
    try {
      await post("/runs/" + runId + "/cancel")
      if (turn === generation.current) {
        const next = detach()
        await load(cid, next).catch(() => {
          if (next === generation.current)
            setError("The reply stopped. Reopen the chat to load your history.")
        })
      }
    } catch {
      if (turn === generation.current) setError("I couldn’t stop this answer. Try again.")
    } finally {
      if (turn === generation.current) setPending(false)
    }
  }

  async function quizAction(quiz: Quiz, action: number | string) {
    const turn = generation.current
    setPending(true)
    setError("")
    try {
      const answer = typeof action === "number"
      const updated = await post<Quiz>("/quizzes/" + quiz.id + (answer ? "/answers" : "/actions"), {
        quiz_id: quiz.id,
        ...(answer ? { question_id: quiz.question?.id, option: action } : { action }),
      })
      if (turn !== generation.current) return
      setQuizzes((old) =>
        old.map((q) => {
          if (q.id === updated.id) return updated
          if (updated.status === "active" && q.status === "active") return { ...q, status: "paused" }
          return q
        }),
      )
    } catch {
      if (turn === generation.current)
        setError("I couldn’t update the quiz. Reopen this chat to check your progress.")
    } finally {
      if (turn === generation.current) setPending(false)
    }
  }

  const results = new Map<string, Quiz>()
  for (const q of quizzes) {
    if (!["completed", "finished"].includes(q.status)) continue
    const turn = messages.findLast((m) => m.quiz_id === q.id)
    if (turn) results.set(turn.id, q)
  }

  return (
    <div className={s.page}>
      <header className={s.header}>
        <Link className={s.brand} href="/">
          ✻ Planet Nostalgia
        </Link>
        <Link href="/library">Library</Link>
        <Link className={s.button} href={guest ? "/login?next=/agent" : "/profile"}>
          {guest ? "Log in" : "Profile"}
        </Link>
      </header>
      <div className={s.layout}>
        <aside className={s.history}>
          <button className={s.button} onClick={() => open()} disabled={!ready}>
            ＋ New chat
          </button>
          <button
            className={s.mobileToggle}
            aria-expanded={showHistory}
            onClick={() => setShowHistory((v) => !v)}
          >
            History {showHistory ? "−" : "+"}
          </button>
          <nav className={showHistory ? s.revealed : ""} aria-label="Conversation history">
            <h2>Recent chats</h2>
            {chats.map((c) => (
              <button key={c.id} aria-current={cid === c.id} onClick={() => open(c.id)}>
                <span dir="auto">{c.title}</span>
              </button>
            ))}
            {!chats.length && <p>{ready ? "Your conversations will appear here." : "Loading…"}</p>}
          </nav>
          <small>English · Français · العربية</small>
        </aside>
        <main className={s.panel}>
          <div className={s.scroll}>
            {!messages.length ? (
              <div className={s.welcome}>
                <Television />
                <h1>Ask Nostalgia</h1>
                <p>
                  Remember a scene but forgot the cartoon?
                  <br />
                  Tell me the little details that stuck with you.
                </p>
                <div className={s.prompts}>
                  {prompts.map(([label, clue]) => (
                    <button
                      key={label}
                      onClick={() => {
                        setText(clue)
                        input.current?.focus()
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className={s.thread}>
                {messages.map((message) => (
                  <Fragment key={message.id}>
                    <Turn
                      message={message}
                      choicesRef={latestChoices}
                      onChoose={
                        message === last && canChoose
                          ? (value) => void send(value, undefined, message.id)
                          : undefined
                      }
                    />
                    {results.has(message.id) && (
                      <Challenge quiz={results.get(message.id)!} disabled onAction={() => {}} />
                    )}
                  </Fragment>
                ))}
                {partial ? (
                  <Turn message={{ id: "pending", role: "assistant", content: partial }} />
                ) : (
                  status && (
                    <p className={s.status} role="status">
                      {status}
                    </p>
                  )
                )}
                {quizzes
                  .filter((q) => ["active", "paused"].includes(q.status))
                  .map((q) =>
                    q.status === "paused" ? (
                      <div className={s.resume} key={q.id}>
                        Quiz paused · {q.answered}/{q.total}
                        <button disabled={pending || !!runId} onClick={() => quizAction(q, "resume")}>
                          Resume quiz
                        </button>
                      </div>
                    ) : (
                      <Challenge
                        key={q.id}
                        quiz={q}
                        disabled={pending || !!runId}
                        onAction={(action) => quizAction(q, action)}
                      />
                    ),
                  )}
                {paused.map((a) => (
                  <div className={s.resume} key={a.id}>
                    Saved search
                    <button
                      disabled={pending || !!runId}
                      onClick={() => send("Resume my saved search.", a.id)}
                    >
                      Resume search
                    </button>
                  </div>
                ))}
                <div ref={bottom} />
              </div>
            )}
          </div>
          {error && (
            <div className={s.error} role="alert">
              {error}
              <button onClick={() => (ready ? open(cid) : location.reload())}>Reload</button>
            </div>
          )}
          <form
            className={s.composer}
            onSubmit={(e) => {
              e.preventDefault()
              void send(text)
            }}
          >
            <textarea
              ref={input}
              maxLength={3000}
              aria-label="Message Nostalgia"
              dir="auto"
              rows={2}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                canChoose && last?.options?.length
                  ? "Choose an option or type your own answer…"
                  : "Tell me what you remember…"
              }
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void send(text)
                }
              }}
            />
            {runId && (
              <button type="button" className={s.stop} disabled={pending} onClick={stop}>
                ■ Stop
              </button>
            )}
            {(!runId || text.trim()) && (
              <button className={s.button} disabled={!ready || pending || !text.trim()}>
                Send ↑
              </button>
            )}
          </form>
        </main>
      </div>
    </div>
  )
}
