/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["mongodb", "sharp", "@anthropic-ai/claude-agent-sdk"],
  devIndicators: false,
  turbopack: { root: process.cwd() },
}
export default nextConfig
