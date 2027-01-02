import Home from "../../../components/Home"

export default async function Show({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <Home page="shows" id={id} />
}
