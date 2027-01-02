#!/bin/sh
# Read-only checks against a running stack. No tools on the host besides Docker.
set -eu
cd "$(dirname "$0")/.."
for service in nginx app web mongo qdrant; do
  id=$(docker compose ps -q "$service")
  if [ -z "$id" ] || [ "$(docker inspect -f '{{.State.Health.Status}}' "$id")" != healthy ]; then
    echo "$service is not healthy yet. Check docker compose ps -a and logs." >&2
    exit 1
  fi
  if [ "$service" != nginx ] && [ -n "$(docker port "$id")" ]; then
    echo "Unexpected published port on $service" >&2
    exit 1
  fi
  test "$(docker inspect -f '{{.HostConfig.ReadonlyRootfs}}' "$id")" = true
  echo "$service healthy"
done

docker compose exec -T nginx sh -ec '
  test ! -e /run/providers; test ! -e /run/planet; test ! -e /run/secrets/settings
  nginx -t -c /etc/planet/nginx.conf
'
docker compose exec -T web sh -ec '
  test ! -e /run/providers; test ! -e /run/mongo; test ! -e /run/secrets/settings
'
demo=$(docker compose exec -T nginx sh -c 'echo "${DEMO_AUTH:-}"')
docker compose exec -T -e "DEMO_AUTH=$demo" app node --require ./runtime.cjs --input-type=module <<'JS'
import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { MongoClient } from "mongodb"
import { get } from "node:http"
import { get as getTLS } from "node:https"
import { checkServerIdentity } from "node:tls"
import { isIP } from "node:net"

for (const path of ["/app/.env", "/run/secrets/settings", "/run/mongo/root"]) assert(!existsSync(path))
assert(existsSync(process.env.CLAUDE_EXECUTABLE))
assert.equal(typeof (await import("@anthropic-ai/claude-agent-sdk")).query, "function")
const mongo = await MongoClient.connect(process.env.MONGO_URI)
try {
  const db = mongo.db()
  const status = await db.command({ connectionStatus: 1 })
  assert.deepEqual(status.authInfo.authenticatedUserRoles, [{role: "readWrite", db: "planet_nostalgia"}])
  console.log("MongoDB app role verified. Shows available:", await db.collection("shows").countDocuments())
} finally {
  await mongo.close()
}
const anonymous = await fetch(process.env.QDRANT_URL + "/collections")
assert([401, 403].includes(anonymous.status))
await anonymous.body?.cancel()

// Use the private proxy address with the public Host and verify the actual certificate.
const host = process.env.SITE_HOST
function request(path, direct = false) {
  return new Promise((resolve, reject) => {
    const options = {hostname: direct ? "127.0.0.1" : "nginx", port: direct ? 3000 : undefined, path, headers: {host: host || "localhost"}}
    if (host && !direct) {
      options.servername = isIP(host) ? "" : host
      options.checkServerIdentity = (_, cert) => checkServerIdentity(host, cert)
    }
    const req = (host && !direct ? getTLS : get)(options, res => {
      let body = ""
      res.on("data", chunk => body += chunk)
      res.on("end", () => resolve({status: res.statusCode, headers: res.headers, body}))
    })
    req.setTimeout(15000, () => req.destroy(Error("Proxy timed out")))
    req.on("error", reject)
  })
}
const gated = process.env.DEMO_AUTH === "required"
if (gated) {
  assert(host)
  for (const path of ["/", "/agent", "/api/v1/health", "/api/v1/uploads"]) {
    const response = await request(path)
    assert.equal(response.status, 401)
    assert.match(response.headers["www-authenticate"], /^Basic /)
    assert(response.headers["strict-transport-security"])
    assert.equal(response.headers["x-content-type-options"], "nosniff")
  }
}
const health = await request("/api/v1/health", gated)
assert.equal(health.status, 200)
const state = JSON.parse(health.body)
assert(state.ok && state.semantic_ready)
const page = await request("/agent", gated)
assert.equal(page.status, 200)
assert.match(page.headers["content-security-policy"], /'nonce-/)
if (!gated) assert.equal(page.headers["x-content-type-options"], "nosniff")
if (host && !gated) assert(page.headers["strict-transport-security"])
assert.equal((await request("/.env")).status, 404)
console.log("Nginx, agent page, security headers and database authentication passed. Mode:", state.agent_mode)
JS
