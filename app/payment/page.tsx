import { ArtistPass } from "./ArtistPass"
import { destination, type AccountPageProps } from "../login/destination"

export default async function Payment({ searchParams }: AccountPageProps) {
  const next = destination((await searchParams).next)
  return <ArtistPass next={next === "/payment" ? "/" : next} />
}
