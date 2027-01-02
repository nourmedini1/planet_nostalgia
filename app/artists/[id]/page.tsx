import Home from "../../../components/Home"

export default async function Artist({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <Home page="artists" id={id} />
}
