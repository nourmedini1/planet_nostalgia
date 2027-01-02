// Read secrets only inside the server process, never during image build or in Compose environment.
const { readFileSync } = require("node:fs")

const read = (file) => readFileSync(file, "utf8").trim()
const env = process.env
env.MONGO_URI =
  "mongodb://planet:" +
  read("/run/planet/mongo") +
  "@mongo:27017/planet_nostalgia?authSource=planet_nostalgia"
env.QDRANT_API_KEY = read("/run/planet/qdrant")
if (env.SITE_HOST) env.PUBLIC_ORIGIN = "https://" + env.SITE_HOST

env.CLAUDE_EXECUTABLE = "/app/node_modules/@anthropic-ai/claude-agent-sdk-linux-" + process.arch + "/claude"
if (env.PN_ROLE !== "web") {
  const keys = JSON.parse(read("/run/providers/keys"))
  const allow =
    env.PN_ROLE === "catalog"
      ? ["TMDB_READ_TOKEN", "OPENROUTER_API_KEY"]
      : ["ANTHROPIC_API_KEY", "TMDB_READ_TOKEN", "OPENROUTER_API_KEY", "SERPER_API_KEY"]
  for (const key of allow) if (keys[key]) env[key] = keys[key]
}
if (env.AGENT_MODE === "auto") env.AGENT_MODE = env.ANTHROPIC_API_KEY ? "live" : "catalog"
if (env.AGENT_MODE === "catalog") delete env.ANTHROPIC_API_KEY
if (env.PN_ROLE === "primary" && env.AGENT_MODE === "live" && !env.ANTHROPIC_API_KEY) {
  throw Error("Set ANTHROPIC_API_KEY or use AGENT_MODE=catalog.")
}
