import { notFound } from "next/navigation"
import Home from "../../components/Home"

const sections = [
  "posts",
  "saved",
  "liked",
  "works",
  "reposts",
  "artists",
  "dashboard",
  "watchlist",
  "recommendations",
]

export default async function Section({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params
  if (!sections.includes(section)) notFound()
  return <Home key={section} page={section} />
}
