"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useState, type FormEvent } from "react"
import { api } from "./client"
import css from "./Community.module.css"

type User = { id: string; display_name: string; role: string; avatar_url?: string | null } | null
type Show = { id: string; title: string }
type Row = Record<string, any>
type Refresh = () => void
const size = 10
const errorText = (e: unknown) => (e instanceof Error ? e.message : "Please try again.")
const send = (path: string, method: string, values?: Row) =>
  api(path, { method, body: JSON.stringify(values) })

function useResource(path: string, version = 0): { data?: Row; error?: string } {
  const [result, setResult] = useState<{ path: string; data?: Row; error?: string }>({ path: "" })
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    api(path, { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setResult({ path, data })
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResult({ path, error: errorText(error) })
      })
    return () => controller.abort()
  }, [path, version])
  return result.path === path ? result : {}
}

function useAction() {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  async function run(work: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setMessage("")
    try {
      await work()
    } catch (error) {
      setMessage(errorText(error))
    } finally {
      setBusy(false)
    }
  }
  return {
    run,
    busy,
    warning: message && (
      <p role="alert" className={css.error}>
        {message}
      </p>
    ),
  }
}

function Avatar({ author }: { author: Row }) {
  return (
    <span className={css.avatar}>
      {author?.avatar_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img alt="" src={author.avatar_url} referrerPolicy="no-referrer" />
      ) : (
        author?.display_name?.[0]?.toUpperCase() || "✻"
      )}
    </span>
  )
}

function Composer({
  item,
  art,
  done,
  cancel,
  archive = false,
}: {
  item?: Row
  art: boolean
  archive?: boolean
  done: Refresh
  cancel?: Refresh
}) {
  const [image, setImage] = useState(item?.image_url ?? "")
  const [video, setVideo] = useState(item?.video_url ?? "")
  const [tags, setTags] = useState<Show[]>(item?.shows ?? [])
  const [query, setQuery] = useState("")
  const [search, setSearch] = useState("")
  const { busy, run, warning } = useAction()
  const results = useResource(search ? "/shows?limit=6&q=" + encodeURIComponent(search) : "")

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fields = Object.fromEntries(new FormData(form))
    run(async () => {
      const path = art ? "/me/artworks" : "/posts"
      await send(item ? path + "/" + item.id : path, item ? "PATCH" : "POST", {
        ...fields,
        image_url: image.trim() || null,
        ...(!art && { video_url: video || null }),
        show_ids: tags.map((show) => show.id),
      })
      form.reset()
      setImage("")
      setVideo("")
      setTags([])
      setSearch("")
      setQuery("")
      done()
    })
  }

  return (
    <form className={css.composer} onSubmit={submit}>
      {art && (
        <input
          aria-label="Artwork title"
          name="title"
          placeholder="Artwork title"
          required
          maxLength={150}
          defaultValue={item?.title}
        />
      )}
      <textarea
        aria-label={art ? "Description" : "Post text"}
        name={art ? "description" : "text"}
        rows={3}
        placeholder={art ? "Tell us about your artwork" : "Which cartoon could you still quote from memory?"}
        defaultValue={art ? item?.description : item?.text}
        required={!art && !image.trim() && !video}
        maxLength={art ? 2000 : 4000}
      />
      {tags.length > 0 && (
        <div className="row">
          {tags.map((show) => (
            <button
              key={show.id}
              className={css.tag}
              type="button"
              onClick={() => setTags(tags.filter((t) => t.id !== show.id))}
            >
              {show.title} ×
            </button>
          ))}
        </div>
      )}
      <details open={art || !!item?.image_url || !!item?.video_url}>
        <summary>{art ? "Artwork image and show tags" : "Add a photo, video or show tag"}</summary>
        <div className={css.stack}>
          <input
            aria-label="Image URL"
            maxLength={2048}
            placeholder="Paste an image link"
            value={image}
            disabled={busy || !!video}
            onChange={(e) => setImage(e.target.value)}
          />
          <label>
            Upload a JPEG, PNG or WebP up to 5 MB{!art && " or an MP4 up to 15 MB"}
            <input
              type="file"
              disabled={busy}
              accept={art ? "image/png,image/jpeg,image/webp" : "image/png,image/jpeg,image/webp,video/mp4"}
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (!file) return
                e.target.value = ""
                run(async () => {
                  if (art && file.type === "video/mp4") throw new Error("Choose a picture for your artwork.")
                  const data = new FormData()
                  data.set("file", file)
                  const uploaded = await api("/uploads", { method: "POST", body: data })
                  const isVideo = uploaded.type === "video/mp4"
                  setVideo(isVideo ? uploaded.url : "")
                  setImage(isVideo ? "" : uploaded.url)
                })
              }}
            />
          </label>
          {video && (
            <div className="row">
              <video
                className={css.art}
                aria-label="Video preview"
                src={video}
                controls
                playsInline
                preload="metadata"
              />
              <button type="button" className={css.action} onClick={() => setVideo("")}>
                Remove video
              </button>
            </div>
          )}
          {image && (
            <div className="row">
              {/^(https?:\/\/|\/api\/v1\/uploads\/)/.test(image) && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  className={css.preview}
                  src={image}
                  alt="Selected attachment"
                  referrerPolicy="no-referrer"
                />
              )}
              <button type="button" className={css.action} onClick={() => setImage("")}>
                Remove picture
              </button>
            </div>
          )}
          <div className="row">
            <input
              aria-label="Find a show to tag"
              placeholder="Find a show to tag"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  setSearch(query.trim())
                }
              }}
            />
            <button type="button" className="btn" onClick={() => setSearch(query.trim())}>
              Find
            </button>
          </div>
          {results.error && <p role="alert">{results.error}</p>}
          {search && !results.data && !results.error && <p role="status">Finding shows…</p>}
          {results.data && (
            <div className="row">
              {!results.data.results.length && "No matching shows."}
              {results.data.results.map(({ show }: { show: Show }) => (
                <button
                  key={show.id}
                  className={css.tag}
                  type="button"
                  disabled={tags.length >= 10 || tags.some((t) => t.id === show.id)}
                  onClick={() => {
                    setTags([...tags, show])
                    setQuery("")
                    setSearch("")
                  }}
                >
                  + {show.title}
                </button>
              ))}
            </div>
          )}
        </div>
      </details>
      {warning}
      <div className="row">
        {art && !archive && (
          <select aria-label="Visibility" name="status" defaultValue={item?.status ?? "draft"}>
            <option value="draft">Private draft</option>
            <option value="published">Public gallery</option>
          </select>
        )}
        <button disabled={busy || (art && !image.trim())} className="btn pink">
          {item ? "Save changes" : archive ? "Add to archive" : art ? "Save artwork" : "Post"}
        </button>
        {cancel && (
          <button className={css.action} type="button" onClick={cancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  )
}

function CommentForm({ path, initial, done }: { path: string; initial?: string; done: Refresh }) {
  const { warning, run, busy } = useAction()
  return (
    <form
      className={css.inline}
      onSubmit={(e) => {
        e.preventDefault()
        const form = e.currentTarget
        const text = new FormData(form).get("text")
        run(async () => {
          await send(path, initial ? "PATCH" : "POST", { text })
          form.reset()
          done()
        })
      }}
    >
      <input
        required
        maxLength={2000}
        name="text"
        defaultValue={initial}
        aria-label={initial ? "Edit comment" : "Comment"}
        placeholder="Add a comment…"
      />
      <button disabled={busy} className="btn">
        {initial ? "Save" : "Send"}
      </button>
      {warning}
    </form>
  )
}

function Comment({ row, user, refresh }: { row: Row; user: User; refresh: Refresh }) {
  const [mode, setMode] = useState("")
  const { warning, busy, run } = useAction()
  const path = "/comments/" + row.id
  function done() {
    setMode("")
    refresh()
  }
  return (
    <div className={css.comment}>
      <strong>{row.author.display_name}</strong> <span dir="auto">{row.text}</span>
      {user && (
        <div className={css.buttons}>
          <button
            disabled={busy}
            aria-pressed={row.liked}
            onClick={() =>
              run(async () => {
                await send("/content/comment/" + row.id + "/likes", row.liked ? "DELETE" : "POST")
                refresh()
              })
            }
          >
            ♥ {row.like_count}
          </button>
          {!row.parent_comment_id && (
            <button onClick={() => setMode(mode === "reply" ? "" : "reply")}>
              {mode === "reply" ? "Cancel" : "Reply"}
            </button>
          )}
          {row.author.id === user.id && (
            <>
              <button onClick={() => setMode(mode === "edit" ? "" : "edit")}>
                {mode === "edit" ? "Cancel" : "Edit"}
              </button>
              <button
                disabled={busy}
                onClick={() => {
                  if (window.confirm("Delete your comment?"))
                    run(async () => {
                      await send(path, "DELETE")
                      refresh()
                    })
                }}
              >
                Delete
              </button>
            </>
          )}
        </div>
      )}
      {warning}
      {mode && (
        <CommentForm
          key={mode}
          path={mode === "edit" ? path : path + "/replies"}
          initial={mode === "edit" ? row.text : undefined}
          done={done}
        />
      )}
      {row.replies?.map((reply: Row) => (
        <Comment key={reply.id} user={user} row={reply} refresh={refresh} />
      ))}
    </div>
  )
}

function ArtworkButton({ item, refresh }: { item: Row; refresh: Refresh }) {
  const { busy, run, warning } = useAction()
  const posted = item.status === "published"
  return (
    <>
      <button
        className={posted ? "btn pink" : "btn " + css.active}
        disabled={busy}
        onClick={() =>
          run(async () => {
            await send("/me/artworks/" + item.id, "PATCH", { status: posted ? "draft" : "published" })
            refresh()
          })
        }
      >
        {posted ? "Unpost" : "Post"}
      </button>
      {warning}
    </>
  )
}

function WorkArchive() {
  const [offset, setOffset] = useState(0)
  const [posted, setPosted] = useState(true)
  const [adding, setAdding] = useState(false)
  const [revision, setRevision] = useState(0)
  const status = posted ? "published" : "draft"
  const { data, error } = useResource(
    "/me/artworks?status=" + status + "&limit=" + (size + 1) + "&offset=" + offset,
    revision,
  )
  const items: Row[] = data?.items ?? []
  function changePage(next: boolean) {
    setPosted(next)
    setOffset(0)
  }
  function refresh() {
    if (items.length === 1 && offset) setOffset(offset - size)
    setRevision((n) => n + 1)
  }
  return (
    <section className={css.stack}>
      <div className={css.tabs}>
        <button className="btn" aria-pressed={posted} onClick={() => changePage(true)}>
          Posted Works
        </button>
        <button className="btn" aria-pressed={!posted} onClick={() => changePage(false)}>
          Archived Work
        </button>
        <button className="btn" aria-expanded={adding} onClick={() => setAdding(!adding)}>
          {adding ? "Cancel" : "+ Add a work"}
        </button>
      </div>
      {adding && (
        <div className={css.editor}>
          <h2>New artwork</h2>
          <p>New work stays private until you post it.</p>
          <Composer
            art
            archive
            done={() => {
              setAdding(false)
              changePage(false)
              setRevision((n) => n + 1)
            }}
          />
        </div>
      )}
      {error && (
        <p role="alert" className={css.error}>
          {error}{" "}
          <button className={css.action} onClick={refresh}>
            Retry
          </button>
        </p>
      )}
      {!data && !error && <p role="status">Loading…</p>}
      {data && !items.length && <p role="status">Nothing here yet.</p>}
      <div className={css.works}>
        {items.slice(0, size).map((item) => (
          <article className={"panel " + css.work} key={item.id}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={item.image_url} alt={item.title} loading="lazy" referrerPolicy="no-referrer" />
            <strong dir="auto">{item.title}</strong>
            <ArtworkButton item={item} refresh={refresh} />
          </article>
        ))}
      </div>
      <Pager offset={offset} setOffset={setOffset} more={items.length > size} />
      <Link href="/dashboard" className="plain-link">
        Edit your work and see engagement →
      </Link>
    </section>
  )
}

function Pager({
  offset,
  setOffset,
  more,
}: {
  offset: number
  setOffset: (offset: number) => void
  more: boolean
}) {
  if (!offset && !more) return null
  return (
    <div className="row">
      {!!offset && (
        <button className="btn" onClick={() => setOffset(offset - size)}>
          ← Previous
        </button>
      )}
      {more && (
        <button className="btn" onClick={() => setOffset(offset + size)}>
          Next →
        </button>
      )}
    </div>
  )
}

export function SocialCard({
  item,
  user,
  refresh,
  list,
}: {
  item: Row
  user: User
  refresh: Refresh
  list?: "liked" | "reposts"
}) {
  const pathname = usePathname()
  const [offset, setOffset] = useState(0)
  const row = item.original ?? item
  const [editing, setEditing] = useState(false)
  const [open, setOpen] = useState(false)
  const [version, setVersion] = useState(0)
  const [visible, setVisible] = useState(false)
  const { warning, busy, run } = useAction()
  const type = row.type ?? "review"
  const art = type === "artwork"
  const author = row.author
  const poster = list && !row.image_url && !row.video_url ? row.shows?.find((show: Row) => show.poster) : null
  const path = "/content/" + type + "/" + row.id
  const comments = useResource(
    open ? path + "/comments?limit=" + (size + 1) + "&offset=" + offset : "",
    version,
  )
  const thread: Row[] = comments.data?.items ?? []
  const own = !!user && user.id === author?.id
  const publicItem = row.status !== "draft"
  const editUrl = (art ? "/me/artworks/" : "/posts/") + row.id
  const update = () => {
    setVersion((v) => v + 1)
    refresh()
  }
  const toggle = (kind: string, active: boolean) =>
    run(async () => {
      await send(path + "/" + kind, active ? "DELETE" : "POST")
      refresh()
    })
  return (
    <article className={"panel " + css.card + (list ? " " + css.listCard : "")}>
      {item.reposted_by && <small>↻ Reposted by {item.reposted_by.display_name}</small>}
      <div className={css.byline}>
        <Avatar author={author} />
        <div>
          {art ? (
            <Link href={"/artists/" + author.id}>{author.display_name}</Link>
          ) : (
            <strong>{author.display_name}</strong>
          )}
          <small>
            {new Date(row.created_at || row.updated_at).toLocaleDateString(undefined, {
              month: "short",
              day: "numeric",
              year: "numeric",
            })}
          </small>
        </div>
        {type === "review" && <span className={css.rating}>★ {row.rating}/10</span>}
        {art && <span className={css.rating}>{publicItem ? "Fan art" : "Private draft"}</span>}
        {!list && own && type !== "review" && (
          <div className={css.buttons}>
            <button onClick={() => setEditing(!editing)}>{editing ? "Close" : "Edit"}</button>
            <button
              disabled={busy}
              onClick={() => {
                if (window.confirm("Delete this " + type + " and its comments?"))
                  run(async () => {
                    await send(editUrl, "DELETE")
                    refresh()
                  })
              }}
            >
              Delete
            </button>
          </div>
        )}
      </div>
      {editing ? (
        <Composer
          item={row}
          art={art}
          done={() => {
            setEditing(false)
            refresh()
          }}
          cancel={() => setEditing(false)}
        />
      ) : (
        <>
          {row.title && <h3>{row.title}</h3>}
          {row.video_url && (
            <video
              className={css.art}
              aria-label="Post attachment"
              src={row.video_url}
              controls
              playsInline
              preload="metadata"
            />
          )}
          {(row.image_url || poster) && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className={css.art}
              alt={poster ? poster.title + " poster" : row.title || "Post attachment"}
              loading="lazy"
              referrerPolicy="no-referrer"
              src={row.image_url || poster?.poster}
            />
          )}
          {row.contains_spoilers && !visible ? (
            <button className={css.action} onClick={() => setVisible(true)}>
              Show spoiler
            </button>
          ) : (
            <p dir="auto" className={css.copy}>
              {row.text || row.comment || row.description}
            </p>
          )}
          {!!row.shows?.length && (
            <div className="row">
              {row.shows.map((s: Show) => (
                <Link className={css.tag} key={s.id} href={"/shows/" + s.id}>
                  {s.title}
                </Link>
              ))}
            </div>
          )}
        </>
      )}
      {list && user && (
        <div>
          <button
            className={"btn " + css.active}
            disabled={busy}
            onClick={() => toggle(list === "liked" ? "likes" : "reposts", true)}
          >
            {list === "liked" ? "♡ Unlike" : "↳↰ Undo repost"}
          </button>
        </div>
      )}
      {!list && publicItem && (
        <div className={css.buttons}>
          {user ? (
            <button disabled={busy} aria-pressed={row.liked} onClick={() => toggle("likes", row.liked)}>
              ♥ {row.liked ? "Liked" : "Like"} {row.like_count}
            </button>
          ) : (
            <span>♥ {row.like_count}</span>
          )}
          <button aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? "Hide comments" : "Comments"} {row.comment_count}
          </button>
          {user ? (
            <>
              <button
                disabled={busy}
                aria-pressed={row.reposted}
                onClick={() => toggle("reposts", row.reposted)}
              >
                ↻ {row.reposted ? "Undo repost" : "Repost"} {row.repost_count}
              </button>
              <button disabled={busy} aria-pressed={row.saved} onClick={() => toggle("saves", row.saved)}>
                {row.saved ? "✓ Saved" : "Save"}
              </button>
            </>
          ) : (
            <Link href={"/login?next=" + encodeURIComponent(pathname)}>Log in to join in</Link>
          )}
        </div>
      )}
      {warning}
      {open && (
        <div className={css.stack}>
          {user && (
            <CommentForm
              path={path + "/comments"}
              done={() => {
                setOffset(0)
                update()
              }}
            />
          )}
          {comments.error && <p role="alert">{comments.error}</p>}
          {thread.slice(0, size).map((row) => (
            <Comment key={row.id} row={row} user={user} refresh={update} />
          ))}
          {comments.data && !thread.length && <p>{offset ? "No more comments." : "No comments yet."}</p>}
          <Pager offset={offset} setOffset={setOffset} more={thread.length > size} />
        </div>
      )}
    </article>
  )
}

export function Community({ page, user, id }: { page: string; user: User; id?: string }) {
  const [offset, setOffset] = useState(0)
  const [version, setVersion] = useState(0)
  const [mine, setMine] = useState(false)
  const [adding, setAdding] = useState(false)
  const dashboard = page === "dashboard"
  const gallery = page === "artists"
  const composer = page === "posts"
  const works = page === "works"
  const list = page === "liked" || page === "reposts" ? page : undefined
  const allowed = dashboard || works ? user?.role === "artist" : !!user || gallery || composer
  const endpoints: Record<string, string> = {
    artists: "/artists" + (id ? "/" + id : ""),
    dashboard: "/me/artworks",
    saved: "/me/saved",
    liked: "/me/liked",
    reposts: "/me/feed",
    posts: mine ? "/me/posts" : "/feed",
  }
  const endpoint = endpoints[page]
  const { data, error } = useResource(
    allowed && endpoint ? endpoint + "?limit=" + (size + 1) + "&offset=" + offset : "",
    version,
  )
  const stats = useResource(dashboard && allowed ? "/me/artist/dashboard" : "", version)
  const { run, busy, warning } = useAction()
  const refresh = () => setVersion((v) => v + 1)
  if (!allowed && !user)
    return (
      <Link href={"/login?next=/" + page} className="btn">
        Log in to continue
      </Link>
    )
  if (!allowed)
    return (
      <section className={"panel " + css.stack}>
        <h2>Share your fan art</h2>
        <p>Activate your artist profile to publish artwork, keep drafts and see how people respond.</p>
        <button
          className="btn"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await send("/auth/artist/activate", "POST")
              window.location.reload()
            })
          }
        >
          Activate artist profile
        </button>
        {warning}
      </section>
    )
  if (works) return <WorkArchive />
  const items: Row[] = data?.items ?? data?.artworks ?? []
  function afterRemoval() {
    if (items.length === 1 && offset) setOffset(offset - size)
    refresh()
  }
  const total = (key: string) => stats.data?.artworks.reduce((sum: number, row: Row) => sum + row[key], 0)
  const newPost = composer && user && (
    <button className="btn" aria-label="New post" aria-expanded={adding} onClick={() => setAdding(!adding)}>
      {adding ? "Cancel" : "+ New post"}
    </button>
  )
  return (
    <div className={composer ? css.posts : undefined}>
      <div className={list || composer ? css.list : css.stack}>
        {dashboard && stats.error && <p role="alert">{stats.error}</p>}
        {dashboard && stats.data && (
          <section className={css.metrics}>
            <span>
              <b>{total("like_count")}</b> Total likes
            </span>
            <span>
              <b>{total("comment_count")}</b> Total comments
            </span>
            <span>
              <b>{total("repost_count")}</b> Total reposts
            </span>
            <span>
              <b>{stats.data.profile_views}</b> Profile views in 30 days
            </span>
            <span>
              <b>{stats.data.published_artwork_count}</b> Published works
            </span>
            <Link className="btn" href="/works">
              Manage works
            </Link>
            <Link className="btn" href={"/artists/" + user!.id}>
              My gallery
            </Link>
          </section>
        )}
        {newPost && <div className={css.mobilePost}>{newPost}</div>}
        {((composer && adding) || dashboard) && user && (
          <div className={css.editor}>
            <h2>{dashboard ? "Add artwork" : "Start a conversation"}</h2>
            <Composer
              art={dashboard}
              done={() => {
                setAdding(false)
                setOffset(0)
                refresh()
              }}
            />
          </div>
        )}
        {composer && user && (
          <div className="row">
            <button
              className={"btn" + (!mine ? " pink" : "")}
              aria-pressed={!mine}
              onClick={() => {
                setMine(false)
                setOffset(0)
              }}
            >
              Everyone
            </button>
            <button
              className={"btn" + (mine ? " pink" : "")}
              aria-pressed={mine}
              onClick={() => {
                setMine(true)
                setOffset(0)
              }}
            >
              My posts
            </button>
          </div>
        )}
        {gallery && data?.artist && (
          <div className={css.profile}>
            <Avatar author={data.artist} />
            <div>
              <h2>{data.artist.display_name}</h2>
              <p>{data.artist.bio}</p>
            </div>
          </div>
        )}
        {error && (
          <p role="alert" className={css.error}>
            {error}{" "}
            <button className={css.action} onClick={refresh}>
              Retry
            </button>
          </p>
        )}
        {!data && !error && <p role="status">Loading…</p>}
        {data && !items.length && (
          <p className="panel">
            {page === "saved"
              ? "Save a post to find it here."
              : list
                ? "Nothing here yet."
                : gallery
                  ? "No published work here yet."
                  : dashboard
                    ? "Your artwork and private drafts will appear here."
                    : "No posts yet."}
          </p>
        )}
        <div className={gallery && !id ? css.artists : list ? css.list : css.stack}>
          {items.slice(0, size).map((item) => {
            if (gallery && !id)
              return (
                <Link key={item.id} className={"panel " + css.profile} href={"/artists/" + item.id}>
                  <Avatar author={item} />
                  <div>
                    <h3>{item.display_name}</h3>
                    <p>{item.bio || "View gallery →"}</p>
                  </div>
                </Link>
              )
            const insights = dashboard && stats.data?.artworks.find((r: Row) => r.artwork.id === item.id)
            return (
              <div key={item.id}>
                <SocialCard item={item} user={user} refresh={list ? afterRemoval : refresh} list={list} />
                {insights && (
                  <div className={css.insights}>
                    <div className="row">
                      <strong>{insights.search_count_30d} searches for linked shows in 30 days</strong>
                      <ArtworkButton item={item} refresh={refresh} />
                    </div>
                    {insights.recent_comments.map((r: Row) => (
                      <p key={r.id}>
                        <b>{r.author.display_name}</b> {r.text}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
        <Pager offset={offset} setOffset={setOffset} more={items.length > size} />
      </div>
      {composer && (
        <aside className={css.gutter}>
          {newPost}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/panda.png" alt="" />
        </aside>
      )}
    </div>
  )
}
