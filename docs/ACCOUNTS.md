# Accounts and the Artist Pass demo

## Try the account flow

- Open [Sign up](http://localhost:3000/signup) to create a free fan or artist account. Both roles can participate in the community. Artists can also use [My works](http://localhost:3000/works) and the [dashboard](http://localhost:3000/dashboard).
- Use [Log in](http://localhost:3000/login) for an existing account. A local `next` destination, such as `/login?next=/watchlist`, survives switching between login and registration. The legacy `/login?mode=register` link still works.
- Open [My profile](http://localhost:3000/profile) to edit the display name and bio, upload or link an avatar, view a saved cartoon match, or change account details. Changing the email or password and deleting the account require the current password. Deletion is permanent.
- Fans can activate an artist account from [Artist Pass](http://localhost:3000/payment). An artist who just signed up can skip the demo and use the gallery immediately. The two example plans, **Creator Monthly** and **Studio Yearly**, have identical features. No payment details, charges, subscriptions or renewals are involved.
- Use [Log out](http://localhost:3000/logout) and confirm to revoke the current session. Visiting the page alone keeps the account signed in.

## API examples

Use same-origin requests. The session cookie is HttpOnly and attached automatically by the browser. The [account and community API reference](SOCIAL.md) lists all endpoints, upload limits and password requirements.

```ts
import { api } from "@/components/client"

await api("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) })
const { user } = await api("/auth/me")
await api("/auth/profile", { method: "PATCH", body: JSON.stringify({ bio: "Saturday morning cartoons" }) })
await api("/auth/artist/activate", { method: "POST", body: JSON.stringify({ plan: "yearly" }) })
```

The activation endpoint accepts only `monthly` or `yearly` in the optional `plan` field. An empty request is supported for older clients and keeps any saved choice. An unknown plan, a user ID, or any extra field returns HTTP 422. The server uses the signed-in account. Its private profile includes `role` and `artist_pass_plan`, which is null until a choice is saved.

## Sessions and compatibility

Existing user IDs, fan and artist roles, padded Python scrypt hashes and unexpired MongoDB account sessions are retained. The demo pass is optional for existing accounts. Browser-only role flags from the frontend mock have no effect on access.

A guest arriving from the persona quiz can sign in or register and return to `/persona?match=<id>` to save the result. For example, a login link can use `"/login?next=" + encodeURIComponent("/persona?match=" + id)`. Only matches owned by the active guest session transfer at sign-in. Guest conversations remain separate and switching between signed-in accounts leaves matches with their original owner.

Run `npm test` with the local database available. The test harness creates a temporary database and synthetic accounts to exercise these boundaries.
