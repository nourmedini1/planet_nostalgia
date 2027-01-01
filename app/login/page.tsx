import { AccountForm } from "./AccountForm"
import { destination, type AccountPageProps } from "./destination"

export default async function Login({ searchParams }: AccountPageProps) {
  const { mode, next } = await searchParams
  return <AccountForm register={mode === "register"} next={destination(next)} />
}
