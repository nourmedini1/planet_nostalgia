export type LibraryShow = {
  id: string
  title: string
  original_title?: string
  aliases?: Record<string, string[]>
}

function words(text: string) {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
}

// Old bookmarks used both whole titles ("danny-phantom") and shorthand ("gumball").
// Prefer exact titles. For a remake or an ambiguous nickname, let the viewer choose.
export function resolveLibrarySlug(slug: string, shows: LibraryShow[]) {
  const name = words(slug)
  const direct = shows.find((show) => show.id === slug)
  if (direct) return direct.id
  if (!name) return
  const exact = shows.filter((show) =>
    [show.title, show.original_title, ...Object.values(show.aliases ?? {}).flat()].some(
      (alias) => alias && words(alias) === name,
    ),
  )
  if (exact.length) return exact.length === 1 ? exact[0].id : undefined
  if (name.length < 4) return
  const partial = shows.filter((show) => (" " + words(show.title) + " ").includes(" " + name + " "))
  if (partial.length === 1) return partial[0].id
}
