# Chat and quiz API

Open [Ask Nostalgia](http://localhost:3000/agent) to try the chat. Set `AGENT_MODE=live` and `ANTHROPIC_API_KEY` on the server for live replies. Keep all provider keys out of the browser. The library remains available in catalog mode.

## Start a conversation

Use these examples in the browser console on the running site. All API paths start with `/api/v1`. The browser sends the HttpOnly session cookie automatically. `POST /sessions` reuses the current account or guest session and creates a guest if needed. [Signing in](SOCIAL.md) opens the account’s own history.

```js
async function chatApi(path, body) {
  const response = await fetch("/api/v1" + path, body === undefined ? {} : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.detail || "Request failed")
  return data
}

await chatApi("/sessions", {})
const chat = await chatApi("/conversations", { title: "After-school cartoons" })
const path = "/conversations/" + chat.id
const run = await chatApi(path + "/messages", {
  text: "I remember a teenage robot trying to fit in at school. What was the show?",
})
```

The message endpoint accepts 1–3,000 characters and returns HTTP 202 with a run ID. A run represents one reply. Send another message to the same conversation to answer a follow-up question or change topics. A new message interrupts the previous run in that conversation.

## Stream and recover replies

```js
function watch(runId, after = 0) {
  const stream = new EventSource(`/api/v1/runs/${runId}/events?after=${after}`)
  const terminal = ["completed", "paused", "cancelled", "failed", "interrupted"]
  for (const kind of ["started", "progress", "tool_result", "delta", "message", ...terminal]) {
    stream.addEventListener(kind, async event => {
      const { seq, data } = JSON.parse(event.data)
      console.log(seq, kind, data.text || data.message || "")
      if (terminal.includes(kind)) {
        stream.close()
        console.log(await chatApi(path))
      }
    })
  }
  return stream
}

const stream = watch(run.id)
```

- Append `data.text` from optional `delta` events while the reply arrives. Replace the preview with the full answer in the `message` event. Read the conversation after a terminal event to display each message’s `content`, `cards` and `sources`. Each show card links to `/shows/{id}`. Fetch extra portraits from `GET /shows/{id}/characters` and use images marked `character`.
- `GET /conversations` lists the viewer’s chats. `GET /conversations/{id}` returns `messages`, `latest_run`, `activities` and `quizzes`. Use this to restore the page after a reload or lost acknowledgement. Never automatically resend a message.
- `GET /runs/{id}` reports the saved status. For `running` or `queued`, reconnect with the last processed sequence number as `after`. Native EventSource retries also send `Last-Event-ID`. The server replays only events after the greater cursor. Discard events from a superseded run.
- Closing the stream stops listening. To stop the work itself, call `await chatApi("/runs/" + run.id + "/cancel", {})`. Cancellation ends the active task. A topic switch or restart can leave a paused task available for explicit resumption.

Resume a paused search after the user chooses it.

```js
const saved = (await chatApi(path)).activities.find(a => a.status === "paused")
if (saved) {
  const next = await chatApi(path + "/messages", {
    text: "Resume my saved search.",
    resume_activity_id: saved.id,
  })
  watch(next.id)
}
```

## Play a quiz

Ask for a quiz through the message endpoint. The default is five spoiler-light questions with four choices each. For episode-specific questions, include the season and last episode watched. Once the reply completes, read the latest quiz from the conversation.

```js
const quiz = (await chatApi(path)).quizzes.find(q => q.status === "active")
if (quiz?.question) {
  const updated = await chatApi("/quizzes/" + quiz.id + "/answers", {
    quiz_id: quiz.id,
    question_id: quiz.question.id,
    option: 0, // First choice. Use 0–3.
  })
  console.log(updated.last_feedback, updated.score, updated.total, updated.question)
}
```

`GET /quizzes/{id}` returns the saved score, count answered, total, status, current question and last feedback. The server scores each question once. Repeating an accepted answer returns the existing state. The next question is null while paused or after the quiz ends.

Send `{ "quiz_id": "<id>", "action": "pause" }` to `POST /quizzes/{id}/actions`. Other actions are `resume`, `finish` and `cancel`. Use the returned quiz to update the controls. A completed, finished or cancelled quiz cannot resume.

Missing sessions return 401. Unavailable or unowned records return 404. A stale unanswered question can return 409, and invalid input returns 422. On a conflict, reload the current quiz before allowing another answer.
