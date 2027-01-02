import { AccountForm } from "../login/AccountForm"
import { destination, type AccountPageProps } from "../login/destination"

export default async function Signup({ searchParams }: AccountPageProps) {
  const { next } = await searchParams
  return <AccountForm register next={destination(next)} />
}
