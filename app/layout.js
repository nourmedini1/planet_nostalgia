import "@fontsource/chewy"
import "@fontsource-variable/fredoka"
import "./globals.css"

export const metadata = {
  title: "Planet Nostalgia",
  description: "Rediscover cartoons, share artwork and find your next series.",
}
export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
