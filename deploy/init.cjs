// One short-lived, networkless container prepares private volumes on first boot.
// Never evaluate .env as shell code or copy unrelated settings into the services.
const fs = require("node:fs")
const { randomBytes } = require("node:crypto")
const { parseEnv } = require("node:util")
const env = parseEnv(fs.readFileSync("/run/secrets/settings", "utf8"))
const providers = ["ANTHROPIC_API_KEY", "TMDB_READ_TOKEN", "OPENROUTER_API_KEY", "SERPER_API_KEY"]
if (!["auto", "live", "catalog"].includes(process.env.AGENT_MODE)) {
  throw Error("Choose AGENT_MODE=auto, live or catalog.")
}
if (process.env.AGENT_MODE === "live" && !env.ANTHROPIC_API_KEY?.trim()) {
  throw Error("Set ANTHROPIC_API_KEY in .env or use AGENT_MODE=auto.")
}

if (
  !["off", "text", "images"].includes(process.env.INDEX_CATALOG) ||
  (process.env.INDEX_CATALOG !== "off" && !env.OPENROUTER_API_KEY?.trim())
) {
  throw Error("Use INDEX_CATALOG=off, or set OPENROUTER_API_KEY and select text or images.")
}

function save(path, value, uid) {
  const temp = path + ".tmp"
  fs.writeFileSync(temp, value, { mode: 0o400 })
  fs.chmodSync(temp, 0o400)
  fs.chownSync(temp, uid, uid)
  fs.renameSync(temp, path)
}
function generate(path, uid) {
  if (!fs.existsSync(path)) save(path, randomBytes(32).toString("hex"), uid)
  const value = fs.readFileSync(path, "utf8")
  if (!/^[0-9a-f]{64}$/.test(value)) throw Error("Invalid database secret at " + path)
  return value
}
generate("/mongo/root", 999)
save("/app-auth/mongo", generate("/mongo/app", 999), 1000)
save("/app-auth/qdrant", generate("/qdrant/key", 10001), 1000)

function keys(dir, names) {
  const values = Object.fromEntries(names.map((name) => [name, env[name]?.trim() || ""]))
  save(dir + "/keys", JSON.stringify(values), 1000)
}
keys("/primary", process.env.AGENT_MODE === "catalog" ? providers.slice(1) : providers)
keys("/catalog", ["TMDB_READ_TOKEN", "OPENROUTER_API_KEY"])

for (const [path, uid] of [
  ["/uploads", 1000],
  ["/vectors", 10001],
  ["/tls", 101],
]) {
  fs.chownSync(path, uid, uid)
  fs.chmodSync(path, 0o700)
}
