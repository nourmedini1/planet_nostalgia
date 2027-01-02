import "@fontsource/chewy"
import "@fontsource-variable/fredoka"
import "./globals.css"
import { connection } from "next/server"

export const metadata = {
  title: "Planet Nostalgia",
  description: "Rediscover cartoons, share artwork and find your next series.",
}
export default async function RootLayout({ children }) {
  await connection()
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
