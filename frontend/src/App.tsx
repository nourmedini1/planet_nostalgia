import React, { useEffect, useRef, useState } from "react";
import { MessageList, type Message } from "@jazzmine-ui/react";
import "@jazzmine-ui/react/styles";
import { api, sdk, safeUrl, type Show, type Quiz } from "./client";
import { recoverChatStream } from "./streamRecovery";
import "./style.css";

type ChatMessage = Message & { cards?: Show[] };

function Planet({ small = false }: { small?: boolean }) {
  return (
    <svg
      className={small ? "planet small" : "planet"}
      viewBox="0 0 120 100"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="planet-fill" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#b4a0ff" />
          <stop offset="1" stopColor="#6250ad" />
        </linearGradient>
      </defs>
      <circle cx="60" cy="48" r="31" fill="url(#planet-fill)" />
      <ellipse
        cx="60"
        cy="51"
        rx="54"
        ry="13"
        fill="none"
        stroke="#ffd7a2"
        strokeWidth="5"
        transform="rotate(-23 60 51)"
      />
      <path
        d="M38 25a31 31 0 0 1 49 30"
        fill="none"
        stroke="#b4a0ff"
        strokeWidth="4"
      />
      <circle cx="102" cy="15" r="3" fill="#ffe0b6" />
      <path d="M13 14v10M8 19h10" stroke="#a99ee2" strokeWidth="2" />
    </svg>
  );
}

function App() {
  const [health, setHealth] = useState<any>(null);
  const [chats, setChats] = useState<any[]>([]);
  const [cid, setCid] = useState<string>("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [runId, setRunId] = useState("");
  const [tab, setTab] = useState<"chat" | "catalog">("chat");
  const [shows, setShows] = useState<Show[]>([]);
  const [catalogTotal, setCatalogTotal] = useState(0);
  const [query, setQuery] = useState("");
  const [genre, setGenre] = useState("");
  const [language, setLanguage] = useState("");
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [activities, setActivities] = useState<any[]>([]);
  const [sources, setSources] = useState<any[]>([]);
  const [suggestions, setSuggestions] = useState<Show[]>([]);
  const [selected, setSelected] = useState<Show | null>(null);
  const [country, setCountry] = useState("");
  const [availability, setAvailability] = useState<any>(null);
  const [rating, setRating] = useState(8);
  const [comment, setComment] = useState("");
  const [reviews, setReviews] = useState<any>(null);
  const [characters, setCharacters] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const [ready, setReady] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const replay = useRef<EventSource | null>(null);
  const streamGeneration = useRef(0);
  const selectedConversation = useRef("");
  const detailGeneration = useRef(0);
  const bottom = useRef<HTMLDivElement>(null);

  const refreshChats = async () =>
    setChats((await api("/conversations")).conversations);
  const loadCatalog = async (
    q = query,
    g = genre,
    l = language,
    offset = 0,
  ) => {
    try {
      const data = await api(
        `/shows?q=${encodeURIComponent(q)}&limit=40&offset=${offset}${g ? "&genre=" + encodeURIComponent(g) : ""}${l ? "&language=" + l : ""}`,
      );
      setShows((old) =>
        offset
          ? [...old, ...data.results.map((r: any) => r.show)]
          : data.results.map((r: any) => r.show),
      );
      setCatalogTotal(data.total);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        await api("/sessions", { method: "POST" });
        const h = await api("/health");
        if (!mounted) return;
        setHealth(h);
        const list = await api("/conversations");
        setChats(list.conversations);
        const last = localStorage.getItem("planet-chat");
        if (last && list.conversations.some((c: any) => c.id === last))
          await openChat(last);
        await loadCatalog("", "", "");
      } catch (e) {
        if (mounted) setError((e as Error).message);
      } finally {
        if (mounted) setReady(true);
      }
    })();
    return () => {
      mounted = false;
      abort.current?.abort();
      replay.current?.close();
    };
  }, []);
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages, status, quiz]);

  async function refreshConversation(id: string, history = false) {
    const data = await api("/conversations/" + id);
    if (selectedConversation.current !== id) return data;
    setActivities(data.activities);
    if (history) setSuggestions([]);
    setQuiz(
      data.quizzes.find((q: Quiz) => q.status === "active") ||
        data.quizzes[0] ||
        null,
    );
    if (history)
      setMessages(
        data.messages.map((m: any) => ({
          id: m.id,
          text: m.content,
          sender: m.role,
          timestamp: m.created_at,
          cards: m.cards || [],
        })),
      );
    return data;
  }
  function detach() {
    streamGeneration.current++;
    abort.current?.abort();
    replay.current?.close();
    setBusy(false);
    setStatus("");
  }
  async function openChat(id: string) {
    detach();
    selectedConversation.current = id;
    setCid(id);
    localStorage.setItem("planet-chat", id);
    setSources([]);
    setSuggestions([]);
    setError("");
    setTab("chat");
    const data = await refreshConversation(id, true);
    if (
      selectedConversation.current === id &&
      data.latest_run?.status === "running"
    )
      attachReplay(data.latest_run.id, id);
  }
  async function newChat() {
    try {
      const data = await api("/conversations", {
        method: "POST",
        body: JSON.stringify({ title: "A new trip down memory lane" }),
      });
      detach();
      selectedConversation.current = data.id;
      setCid(data.id);
      localStorage.setItem("planet-chat", data.id);
      setMessages([]);
      setActivities([]);
      setQuiz(null);
      setSources([]);
      setSuggestions([]);
      setError("");
      setTab("chat");
      await refreshChats();
      return data.id;
    } catch (e) {
      setError((e as Error).message);
      return "";
    }
  }
  function processEvent(event: any) {
    if (event.kind === "started") setRunId(event.run_id);
    if (event.kind === "progress")
      setStatus(
        "Checking the story and your clues…",
      );
    if (event.kind === "tool_result") {
      const result = event.data.result;
      if (result.sources?.length)
        setSources((old) =>
          Array.from(
            new Map([...old, ...result.sources].map((s) => [s.id, s])).values(),
          ),
        );
      if (result.data?.quiz) setQuiz(result.data.quiz);
      if (result.data?.show) setSuggestions([result.data.show]);
      if (Array.isArray(result.data?.results))
        setSuggestions(
          result.data.results
            .filter((r: any) => r.show)
            .map((r: any) => r.show)
            .slice(0, 5),
        );
    }
  }
  function attachReplay(rid: string, id: string) {
    const generation = ++streamGeneration.current;
    setRunId(rid);
    setBusy(true);
    const events = new EventSource("/api/v1/runs/" + rid + "/events", {
      withCredentials: true,
    });
    replay.current = events;
    for (const name of [
      "started",
      "progress",
      "tool_result",
      "message",
      "completed",
      "paused",
      "cancelled",
      "failed",
      "interrupted",
    ])
      events.addEventListener(name, (e) => {
        if (generation !== streamGeneration.current) return;
        const event = JSON.parse((e as MessageEvent).data);
        processEvent(event);
        if (name === "message")
          setMessages((old) =>
            old.some((m) => m.id === rid)
              ? old
              : [
                  ...old,
                  { id: rid, text: event.data.text, sender: "assistant" },
                ],
          );
        if (["completed", "paused", "cancelled", "failed", "interrupted"].includes(name)) {
          events.close();
          setBusy(false);
          setStatus("");
          if (name === "failed") setError(event.data.message);
          void refreshConversation(id, true);
          void refreshChats();
        }
      });
    events.onerror = async () => {
      if (generation !== streamGeneration.current) return;
      setStatus("Reconnecting to your saved answer…");
      try {
        const recovery = await recoverChatStream(id, rid, api);
        if (generation !== streamGeneration.current) return;
        if (!recovery.reconnect) {
          events.close();
          setBusy(false);
          setStatus("");
          setError(recovery.error);
          await refreshConversation(id, true);
          await refreshChats();
        }
        // EventSource reconnects automatically using its last event ID.
      } catch {
        // Keep the existing stream; reconnection must never resend the message.
      }
    };
  }
  async function send(value = text) {
    if (!ready) return;
    if (!value.trim()) return;
    setError("");
    setTab("chat");
    const id = cid || (await newChat());
    if (!id) return;
    detach();
    const generation = streamGeneration.current;
    const controller = new AbortController();
    abort.current = controller;
    setText("");
    setRunId("");
    setBusy(true);
    setStatus("Following the clues…");
    setSuggestions([]);
    setSources([]);
    setMessages((old) => [
      ...old,
      { id: crypto.randomUUID(), text: value, sender: "user" },
    ]);
    let acceptedRunId = "";
    try {
      const response = await sdk.chatStream(
        { message: value, conversation_id: id },
        {
          onIntermediate: (event) => {
            if (generation === streamGeneration.current) {
              if (event.kind === "started" && typeof event.run_id === "string") acceptedRunId = event.run_id;
              processEvent(event);
            }
          },
        },
        { signal: controller.signal, retries: 0 },
      );
      if (generation === streamGeneration.current)
        setMessages((old) => [
          ...old,
          {
            id: response.message_id,
            text: response.response_markdown || response.response,
            sender: "assistant",
          },
        ]);
    } catch (e) {
      if (generation === streamGeneration.current && !controller.signal.aborted) {
        try {
          const recovery = await recoverChatStream(id, acceptedRunId, api);
          if (generation !== streamGeneration.current) return;
          setError(recovery.error);
          if (recovery.reconnect) {
            attachReplay(recovery.runId, id);
            return;
          }
          await refreshConversation(id, true);
        } catch {
          setError("Connection interrupted. Reload this conversation to recover the saved run; your message has not been resent.");
        }
      }
    } finally {
      if (generation === streamGeneration.current) {
        setBusy(false);
        setStatus("");
        await refreshConversation(id, true);
        await refreshChats();
      }
    }
  }
  async function stop() {
    const generation = streamGeneration.current;
    try {
      if (runId) await api("/runs/" + runId + "/cancel", { method: "POST" });
      if (generation !== streamGeneration.current) return;
      detach();
      if (cid) await refreshConversation(cid);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function resume(activity: any) {
    try {
      detach();
      const generation = streamGeneration.current;
      const run = await api("/conversations/" + cid + "/messages", {
        method: "POST",
        body: JSON.stringify({
          text: "Resume this saved activity.",
          resume_activity_id: activity.id,
        }),
      });
      if (generation === streamGeneration.current) attachReplay(run.id, cid);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function answer(index: number) {
    if (!quiz?.question || saving) return;
    setSaving(true);
    const conversation = cid;
    try {
      const updated = await api("/quizzes/" + quiz.id + "/answers", {
        method: "POST",
        body: JSON.stringify({
          quiz_id: quiz.id,
          question_id: quiz.question.id,
          option: index,
        }),
      });
      if (selectedConversation.current === conversation) setQuiz(updated);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  async function inspect(show: Show) {
    const generation = ++detailGeneration.current;
    setSelected(show);
    setAvailability(null);
    setReviews(null);
    setCharacters([]);
    setComment("");
    setError("");
    try {
      const [feedback, cast] = await Promise.all([
        api("/shows/" + show.id + "/reviews"),
        api("/shows/" + show.id + "/characters"),
      ]);
      if (generation !== detailGeneration.current) return;
      setReviews(feedback);
      setCharacters(cast.characters);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const showCards = (list: Show[], compact = false) => (
    <div className={compact ? "show-grid compact" : "show-grid"}>
      {list.map((show) => (
        <button
          className="show-card"
          key={show.id}
          onClick={() => void inspect(show)}
        >
          {show.images.find((i) => i.kind === "poster") ? (
            <img
              src={safeUrl(show.images.find((i) => i.kind === "poster")?.url)}
              alt={show.title + " poster"}
              loading="lazy"
              onError={(e) => {
                e.currentTarget.style.visibility = "hidden";
              }}
            />
          ) : (
            <div className="poster-placeholder">
              <Planet small />
            </div>
          )}
          <div className="show-caption">
            <strong>{show.title}</strong>
            <span>
              {show.first_air_date?.slice(0, 4) || "Year unknown"} <i>·</i>{" "}
              {show.genres?.[0] || "Animation"}
            </span>
          </div>
        </button>
      ))}
    </div>
  );

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            setTab("chat");
          }}
        >
          <Planet small />
          <span>
            planet<span className="brand-sub">nostalgia</span>
          </span>
        </a>
        <button
          className="new-chat"
          disabled={!ready}
          onClick={() => void newChat()}
        >
          <span>＋</span> New conversation
        </button>
        <nav aria-label="Main navigation">
          <button
            className={tab === "chat" ? "nav-item active" : "nav-item"}
            disabled={!ready}
            onClick={() => setTab("chat")}
          >
            <span>✧</span> Your companion
          </button>
          <button
            className={tab === "catalog" ? "nav-item active" : "nav-item"}
            disabled={!ready}
            onClick={() => {
              setTab("catalog");
              void loadCatalog();
            }}
          >
            <span>▦</span> Explore cartoons <small>{catalogTotal || ""}</small>
          </button>
        </nav>
        <div className="sidebar-label">YOUR CONVERSATIONS</div>
        <div className="chat-links">
          {chats.map((c) => (
            <button
              key={c.id}
              className={cid === c.id ? "chat-link selected" : "chat-link"}
              disabled={!ready}
              onClick={() => void openChat(c.id)}
            >
              ◌ <span>{c.title}</span>
            </button>
          ))}
          {!chats.length && (
            <p className="muted tiny">Your next memory starts here.</p>
          )}
        </div>
        <div className="sidebar-bottom">
          <span className="status-dot" />{" "}
          {health?.agent_ready ? "Nostalgia is ready" : "Local catalog preview"}
          <small>English · Français · العربية</small>
          <span className="powered">Built with Jazzmine</span>
        </div>
      </aside>
      <main>
        <header className="topbar">
          <div>
            <span className="eyebrow">YOUR LITTLE CORNER OF THE UNIVERSE</span>
            <h1>
              {tab === "chat"
                ? "The shows stay with us."
                : "Rediscover your favorites."}
            </h1>
          </div>
          <span className="pill">
            A trip down memory lane <span>✦</span>
          </span>
        </header>
        {error && (
          <div className="error" role="alert">
            <span>{error}</span>
            <button aria-label="Dismiss error" onClick={() => setError("")}>
              ×
            </button>
          </div>
        )}
        {!health?.agent_ready && health && (
          <div className="setup-note">
            <span>◈</span>
            <div>
              <strong>The archive is open.</strong> Browse the catalog while the
              Claude connection is being configured. Live identification and
              quizzes will become available when the agent is connected.
            </div>
          </div>
        )}
        {tab === "catalog" ? (
          <section className="catalog">
            <form
              className="catalog-search"
              onSubmit={(e) => {
                e.preventDefault();
                void loadCatalog();
              }}
            >
              <input
                aria-label="Search cartoons"
                placeholder="A title, a character, a little memory…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <select
                aria-label="Filter genre"
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
              >
                <option value="">All genres</option>
                {[
                  "Comedy",
                  "Adventure",
                  "Fantasy",
                  "Action",
                  "Science-Fiction",
                ].map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </select>
              <select
                aria-label="Filter language"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
              >
                <option value="">All languages</option>
                <option value="en">English</option>
                <option value="fr">French</option>
                <option value="ar">Arabic</option>
                <option value="ja">Japanese</option>
              </select>
              <button className="primary" type="submit">
                Search
              </button>
            </form>
            <p className="section-caption">
              {catalogTotal} titles in this view{" "}
              <span>Every story has a source.</span>
            </p>
            {showCards(shows)}
            {shows.length < catalogTotal && (
              <button
                className="secondary load-more"
                onClick={() =>
                  void loadCatalog(query, genre, language, shows.length)
                }
              >
                Load more cartoons
              </button>
            )}
            {!shows.length && (
              <div className="empty-state">
                No titles matched. Try another name or a wider filter.
              </div>
            )}
          </section>
        ) : (
          <section className="chat-panel">
            <div className="chat-scroll">
              {!messages.length ? (
                <div className="welcome">
                  <div className="orbit-decoration">
                    <Planet />
                  </div>
                  <span className="eyebrow">
                    SOMEWHERE BETWEEN “I REMEMBER” AND “FOUND IT”
                  </span>
                  <h2>
                    A little clue.
                    <br />A whole world of memories.
                  </h2>
                  <p>
                    A blue character. An after-school adventure. A name you
                    almost remember.
                    <br className="desktop-break" /> Tell Nostalgia what stuck
                    with you.
                  </p>
                  <div className="prompt-grid">
                    {[
                      {
                        icon: "✧",
                        label: "Find a forgotten show",
                        text: "I remember a blue robot cat with a pocket. What was that show?",
                      },
                      {
                        icon: "↗",
                        label: "Find your next favorite",
                        text: "Recommend cartoons with a sense of adventure, like Avatar.",
                      },
                      {
                        icon: "◇",
                        label: "Put your memory to the test",
                        text: "Give me a spoiler-light quiz about SpongeBob.",
                      },
                    ].map((p) => (
                      <button key={p.label} onClick={() => setText(p.text)}>
                        <span>{p.icon}</span>
                        <strong>{p.label}</strong>
                        <small>{p.text}</small>
                      </button>
                    ))}
                  </div>
                  <div className="welcome-foot">
                    A warm guide to the worlds you grew up with. <span>✦</span>
                  </div>
                </div>
              ) : (
                <div className="conversation-turns">
                  {messages.map((message) => (
                    <div className="conversation-turn" key={message.id}>
                      <MessageList
                        messages={[message]}
                        assistantName="Nostalgia"
                        assistantAvatarFallback="✦"
                        className="nostalgia-messages"
                      />
                      {!!message.cards?.length && (
                        <div className="result-cards" aria-label="Shows mentioned in this reply">
                          <span className="eyebrow">TAKE A CLOSER LOOK</span>
                          {showCards(message.cards, true)}
                        </div>
                      )}
                    </div>
                  ))}
                  {busy && <div className="chat-progress" role="status">{status || "Following the clues…"}</div>}
                </div>
              )}
              {busy && suggestions.length > 0 && (
                <div className="result-cards">
                  <span className="eyebrow">CHECKING THESE POSSIBILITIES</span>
                  {showCards(suggestions, true)}
                </div>
              )}
              {quiz && (
                <div className="quiz-card">
                  <div className="quiz-heading">
                    <span>◇ A little nostalgia challenge</span>
                    <strong>
                      {quiz.score} / {quiz.total}
                    </strong>
                  </div>
                  <div className="quiz-track">
                    <span
                      style={{
                        width: `${(100 * quiz.answered) / quiz.total}%`,
                      }}
                    />
                  </div>
                  <small>
                    Question {Math.min(quiz.answered + 1, quiz.total)} of{" "}
                    {quiz.total} · {quiz.status}
                  </small>
                  {quiz.question && (
                    <>
                      <h3 dir="auto">{quiz.question.question}</h3>
                      <div className="quiz-options">
                        {quiz.question.options.map((o, i) => (
                          <button
                            key={i}
                            disabled={saving}
                            onClick={() => void answer(i)}
                          >
                            <b>{"ABCD"[i]}</b>
                            <span dir="auto">{o}</span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                  {quiz.last_feedback && (
                    <p className="quiz-feedback">
                      {quiz.last_feedback.correct
                        ? "✓ Correct."
                        : "A little refresher:"}{" "}
                      {quiz.last_feedback.explanation}{" "}
                      <a
                        href={safeUrl(quiz.last_feedback.source)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Source ↗
                      </a>
                    </p>
                  )}
                  {["completed", "finished"].includes(quiz.status) && (
                    <h3>
                      Quiz finished — {quiz.score} out of {quiz.total}.
                    </h3>
                  )}
                </div>
              )}
              {activities
                .filter((a) => a.status === "paused")
                .map((a) => (
                  <div className="paused-task" key={a.id}>
                    <span>
                      ◷ Your {a.kind === "quiz" ? "quiz" : "show search"} is
                      saved.
                    </span>
                    <button onClick={() => void resume(a)}>Resume ↗</button>
                  </div>
                ))}
              {sources.length > 0 && (
                <details className="sources">
                  <summary>Sources behind this conversation</summary>
                  {sources.map((s) => (
                    <a
                      key={s.id}
                      href={safeUrl(s.url)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {s.attribution || s.provider} ↗
                    </a>
                  ))}
                </details>
              )}
              <div ref={bottom} />
            </div>
            <form
              className="composer"
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              <textarea
                dir="auto"
                aria-label="Message Nostalgia"
                placeholder="Tell me what you remember…"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    void send();
                  }
                }}
              />
              <div className="composer-bottom">
                <span>
                  English, français, or العربية — make yourself at home.
                </span>
                {busy && (
                  <button
                    type="button"
                    className="stop"
                    disabled={!runId}
                    onClick={() => void stop()}
                  >
                    ■ Stop
                  </button>
                )}
                <button
                  className="send"
                  type="submit"
                  disabled={!ready || !text.trim()}
                  aria-label="Send message"
                >
                  ↑
                </button>
              </div>
            </form>
            <p className="composer-note">
              Memories can be fuzzy. Nostalgia checks its clues.
            </p>
          </section>
        )}
        <footer>
          Catalog data from TVmaze, TMDB, Wikidata, and optional Jikan.{" "}
          <a href="https://www.tvmaze.com/api" target="_blank" rel="noreferrer">
            Source details ↗
          </a>
        </footer>
      </main>
      {selected && (
        <div className="modal-backdrop" onClick={() => setSelected(null)}>
          <section
            className="show-modal"
            role="dialog"
            aria-modal="true"
            aria-label={selected.title}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="close-modal"
              onClick={() => setSelected(null)}
              aria-label="Close show details"
            >
              ×
            </button>
            <span className="eyebrow">
              FROM THE ARCHIVE ·{" "}
              {selected.first_air_date?.slice(0, 4) || "DATE UNKNOWN"}
            </span>
            <h2>{selected.title}</h2>
            <p>
              {selected.descriptions.en ||
                selected.descriptions.fr ||
                Object.values(selected.descriptions)[0] ||
                "A description is not available yet."}
            </p>
            <div className="tags">
              {selected.genres.map((g) => (
                <span key={g}>{g}</span>
              ))}
            </div>
            <div className="modal-links">
              {selected.sources.map((s) => (
                <a
                  key={s.id}
                  href={safeUrl(s.url)}
                  target="_blank"
                  rel="noreferrer"
                >
                  {s.attribution || s.provider} ↗
                </a>
              ))}
            </div>
            <h3>Characters</h3>
            <div className="character-grid">
              {characters.slice(0, 16).map((c) => (
                <div className="character" key={c.id}>
                  {c.images.find((i: any) => i.kind === "character") ? (
                    <img
                      src={safeUrl(
                        c.images.find((i: any) => i.kind === "character").url,
                      )}
                      alt={c.name}
                    />
                  ) : (
                    <span className="character-missing">
                      Portrait unavailable
                    </span>
                  )}
                  <strong>{c.name}</strong>
                  <small>
                    {c.voice_actors?.length
                      ? "Voiced by " +
                        c.voice_actors.map((v: any) => v.name).join(", ")
                      : "Voice credit unavailable"}
                  </small>
                </div>
              ))}
            </div>
            {!characters.length && (
              <p className="muted">No character records available yet.</p>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <h3>Where to watch</h3>
            <form
              className="inline-form"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  setAvailability(
                    await api(
                      "/shows/" +
                        selected.id +
                        "/availability?country=" +
                        country,
                    ),
                  );
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              <select
                required
                aria-label="Viewing country"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
              >
                <option value="">Choose your country</option>
                <option value="FR">France</option>
                <option value="TN">Tunisia</option>
                <option value="US">United States</option>
                <option value="GB">United Kingdom</option>
                <option value="CA">Canada</option>
                <option value="MA">Morocco</option>
                <option value="DZ">Algeria</option>
                <option value="SA">Saudi Arabia</option>
              </select>
              <button className="secondary">Check availability</button>
            </form>
            {availability && (
              <div className="availability">
                <p>
                  {availability.offers
                    .map((o: any) => `${o.provider} (${o.type})`)
                    .join(" · ") || availability.message}
                </p>
                {availability.watch_link && (
                  <a
                    href={safeUrl(availability.watch_link)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    View watch options ↗
                  </a>
                )}
                <small>
                  {availability.attribution} · {availability.country} · Checked{" "}
                  {new Date(availability.checked_at).toLocaleDateString()}
                </small>
              </div>
            )}
            <h3>Your corner of the community</h3>
            <p className="muted">
              {reviews?.rating_count
                ? `${reviews.average}/10 from ${reviews.rating_count} Planet Nostalgia rating${reviews.rating_count === 1 ? "" : "s"}.`
                : "No community ratings yet. Be the first to leave one."}
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setSaving(true);
                try {
                  await api("/shows/" + selected.id + "/review", {
                    method: "PUT",
                    body: JSON.stringify({ rating, comment }),
                  });
                  setReviews(await api("/shows/" + selected.id + "/reviews"));
                  setComment("");
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setSaving(false);
                }
              }}
            >
              <label className="rating-label">
                Your rating{" "}
                <select
                  value={rating}
                  onChange={(e) => setRating(Number(e.target.value))}
                >
                  {Array.from({ length: 10 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1} / 10
                    </option>
                  ))}
                </select>
              </label>
              <textarea
                aria-label="Your review"
                placeholder="What stayed with you? Keep it spoiler-free."
                value={comment}
                maxLength={4000}
                onChange={(e) => setComment(e.target.value)}
              />
              <button className="primary" disabled={saving}>
                {saving ? "Saving…" : "Save my review"}
              </button>
            </form>
            <button
              className="ask-about"
              onClick={() => {
                setText("Tell me about " + selected.title);
                setSelected(null);
                setTab("chat");
              }}
            >
              Ask Nostalgia about this show ↗
            </button>
          </section>
        </div>
      )}
    </div>
  );
}

export default App;
