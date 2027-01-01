import Link from "next/link"
import s from "./RetroNav.module.css"

export function RetroNav({
  user,
  login,
  mode = "app",
  next,
}: {
  user?: { display_name: string } | null
  login?: string
  mode?: "app" | "signup" | "login" | "logout"
  next?: string
}) {
  const suffix = next ? "?next=" + encodeURIComponent(next) : login?.match(/\?.*$/)?.[0] || ""
  return (
    <header className={s.nav}>
      <Link href="/" className={s.brand}>
        <span aria-hidden="true">✻</span> Planet Nostalgia
      </Link>
      <Link href="/" className={s.home}>
        Home
      </Link>
      <Link href="/library" className={s.library}>
        Library
      </Link>
      {mode === "logout" ? null : user ? (
        <Link href="/logout" className={s.button}>
          Log out
        </Link>
      ) : (
        <>
          {mode !== "login" && (
            <Link href={login || "/login" + suffix} className={s.button}>
              Log in
            </Link>
          )}
          {mode !== "signup" && (
            <Link href={"/signup" + suffix} className={s.signup}>
              Sign up
            </Link>
          )}
        </>
      )}
    </header>
  )
}
