# Accounts and community API

All paths below start with `/api/v1`. Use same-origin requests and JSON, except for media uploads. Private operations require a signed-in account. Guest sessions can use the agent and read public content. Responses use `{ "detail": "..." }` for validation and authorization errors. A successful 204 has no body.

## Sign in and manage an account

| Method | Path | JSON fields |
| --- | --- | --- |
| POST | `/sessions` | Reuse the current cookie or create a guest session |
| POST | `/auth/register` | `email`, `password`, `display_name`, optional `role` of `fan` or `artist` |
| POST | `/auth/login` | `email`, `password` |
| POST | `/auth/logout` | No body |
| GET | `/auth/me` | Signed-in profile, including email |
| PATCH | `/auth/profile` | One or more of `display_name`, `bio`, `avatar_url`. Use null to remove an avatar |
| PUT | `/auth/email` | `current_password`, `email` |
| PUT | `/auth/password` | `current_password`, `new_password` |
| POST | `/auth/artist/activate` | Enable artwork publishing, optionally saving a demo `plan` of `monthly` or `yearly` |
| DELETE | `/auth/me` | `current_password`. Permanently deletes this account and its data |

Passwords require 10–128 characters with at least one uppercase letter, one lowercase letter and one number. The API accepts the previous Python backend’s salted scrypt hashes. An opaque, seven-day `pn_session` cookie is HttpOnly, SameSite Strict and secure over HTTPS. Changing a password signs out other sessions. Signing in starts an account session separate from guest conversations.

Account deletion removes the user's uploads, content, saved items, ratings, sessions, conversations and memory. Deleting a post or artwork also removes its discussion and associated interactions. Deleting a single comment promotes any replies to the top level.

## Posts and interactions

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/feed` | Public posts, artwork, reviews and reposts, newest first |
| GET | `/posts`, `/posts/{id}` | Find posts by optional `author_id` and `show_id`, or read one |
| POST | `/posts` | `text`, `image_url` or `video_url`, optional `show_ids` |
| PATCH, DELETE | `/posts/{id}` | Edit selected fields or remove your post |
| GET | `/me/posts`, `/me/saved`, `/me/liked`, `/me/feed` | Your posts, private bookmarks, liked posts and reposts |
| GET, POST, DELETE | `/content/{type}/{id}/likes` | Inspect, like or unlike |
| POST, DELETE | `/content/{type}/{id}/saves` | Save or remove a bookmark |
| POST, DELETE | `/content/{type}/{id}/reposts` | Repost or undo a repost |
| GET, POST | `/content/{type}/{id}/comments` | Read a thread or send `{"text":"I remember this!"}` |
| GET, POST | `/comments/{id}/replies` | Read or send replies to a top-level comment |
| PATCH, DELETE | `/comments/{id}` | Change your comment's `text` or remove it |

Use `post`, `artwork` or `review` as the type. Likes also accept `comment`. Repeating a like, save or repost leaves one record. Posts accept up to 4,000 characters and ten distinct show IDs. Comments accept up to 2,000 characters. Each post needs text or an attachment and accepts at most one picture or video. Set the previous media field to null when switching attachment types.

Top-level comments are newest first, with replies in chronological order. Lists support `?limit=10&offset=0` and return `{items, limit, offset}`. Feed cards include `type`, `author`, related `shows`, counts and the current viewer's `liked`, `saved` and `reposted` flags. Reposts include `reposted_by` and an `original` card. Liked and saved items also wrap the `original` card. The liked list covers posts, artwork and show reviews. It excludes likes on individual comments. These lists skip deleted and unpublished content before applying the page offset. Use the original card's type and ID to unlike or undo a repost.

To try a post from the browser console after signing in, use the same cookie as the app.

```js
const response = await fetch("/api/v1/posts", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ text: "Which cartoon theme do you still remember?" })
})
if (!response.ok) throw new Error((await response.json()).detail)
const post = await response.json()
await fetch("/api/v1/content/post/" + post.id + "/saves", { method: "POST" })
```

## Artists and media

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/artists`, `/artists/{id}` | Public profiles and published artwork |
| GET | `/artworks`, `/artworks/{id}` | Browse, filter by `show_id` or `author_id`, or read one |
| GET | `/me/artworks` | Artist's own gallery, optionally filter by `status=draft` or `status=published` |
| POST | `/me/artworks` | Required `title`, `image_url`, optional `description`, `show_ids`, `status` |
| PATCH, DELETE | `/me/artworks/{id}` | Edit, publish, return to drafts or delete your artwork |
| GET | `/me/artist/dashboard` | Profile views and searches matching linked shows over 30 days, engagement counts and recent comments |
| POST | `/uploads` | Multipart form field `file`. Returns `{id,url,type}` |
| GET | `/uploads/{id}` | Retrieve an attachment after visibility checks |

The artist's `/works` page lists posted works and archived work. Adding a work there creates a private draft. Post and Unpost switch the same artwork between `published` and `draft` through PATCH. The dashboard aggregates engagement across published artwork. Returning published artwork to drafts removes public reposts and bookmarks. Only its owner can access the draft. A file attached elsewhere to a public post or avatar remains visible there. External image URLs are hosted by their source, so use local uploads for private files.

Use either a direct HTTP(S) image URL or the exact relative `url` returned from your own upload. Upload a JPEG, PNG or WebP of up to 5 MiB and 16 megapixels. The server verifies and converts the image to WebP, limits its longest side to 2048 pixels and saves it under a generated filename outside the public folder. For a video post, upload an H.264 MP4 up to 15 MiB and pass the returned relative URL as `video_url`. Videos are only available on posts. The upload endpoint checks the MP4 container and track metadata. Playback supports single byte ranges with HTTP 206 and returns 416 for invalid ranges. Keep the local `.uploads` directory when moving an installation.

```js
async function saveDraft(file) {
  const form = new FormData()
  form.set("file", file)
  const upload = await fetch("/api/v1/uploads", { method: "POST", body: form })
  if (!upload.ok) throw new Error((await upload.json()).detail)
  const { url } = await upload.json()
  return fetch("/api/v1/me/artworks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "First sketch", image_url: url, status: "draft" })
  })
}
```

## Watchlist, ratings and personal recommendations

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/me/watchlist` | Saved series with `added_at` and `show` |
| GET, POST, DELETE | `/me/watchlist/{show_id}` | Check status, add or remove a series |
| PUT | `/shows/{id}/review` | Required integer `rating` from 1 to 10, optional `comment`, `language` and `contains_spoilers` |
| GET | `/shows/{id}/reviews` | Rating statistics, a bounded text sample and the signed-in user's own `viewer_review` |
| GET | `/me/persona` | Current saved persona |
| POST | `/me/persona/generate?language=en` | Generate or refresh a persona from saved and rated shows |
| POST | `/me/recommendations` | Optional `request` and `language` for up to three previously unrated and unsaved picks |

Review updates keep the same ID, preserving social interactions. Rating statistics include all non-test ratings. The written sample combines recent, low-rated and high-rated comments, excluding spoilers unless `?spoilers=true` is supplied. The author can still edit their own review through `viewer_review`. Personalization requires a saved or rated show and Claude access. Supported languages are `en`, `fr` and `ar`.

## Character quiz

The playful character match at [Persona quiz](http://localhost:3000/quiz) is independent of the taste profile generated from ratings. Start with `POST /sessions` for a guest. Requests use the session cookie.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/persona/match` | Send `{"color":"blue","hobby":"drawing","snack":"pizza"}` and receive `id`, `character`, `show`, `title` and `description` |
| GET | `/persona/match/{id}` | Read a result from this session or account for up to 24 hours |
| POST | `/me/persona/match` | Send only `{"id":"<result-id>"}` to replace the signed-in user’s saved match |
| GET | `/me/persona/match` | Read the saved profile match, which persists beyond the temporary result |

Each answer is a nonempty string of up to 100 characters. The quiz needs a populated cast. It selects a character from actual show credits and uses Claude for the playful description when available. A local match keeps the quiz usable without a key. An absent character image falls back to a labeled show poster or an initial. Signing in or registering preserves the guest’s pending result. The user must still choose to save it.
