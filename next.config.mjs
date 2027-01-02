/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(process.env.PN_STANDALONE === "1" ? { output: "standalone" } : {}),
  poweredByHeader: false,
  serverExternalPackages: ["mongodb", "sharp", "@anthropic-ai/claude-agent-sdk"],
  devIndicators: false,
  turbopack: { root: process.cwd() },
}
export default nextConfig
