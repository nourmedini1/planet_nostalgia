import Home from "../../components/Home"

export default async function Library({ searchParams }) {
  const query = new URLSearchParams()
  for (const [name, value] of Object.entries(await searchParams)) {
    if (typeof value === "string" && value.trim()) query.set(name, value.trim())
  }
  return <Home page="library" query={query.toString()} />
}
