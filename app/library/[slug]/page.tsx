import { redirect } from "next/navigation"
import { db } from "@/lib/db"
import { resolveLibrarySlug, type LibraryShow } from "./resolve"

export default async function LibraryShow({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const records = (await db()).collection("shows")
  const projection = { _id: 0, id: 1, title: 1, original_title: 1, aliases: 1 }
  const shows = await records.find<LibraryShow>({}, { projection }).toArray()
  const id = resolveLibrarySlug(slug, shows)
  if (id) redirect("/shows/" + encodeURIComponent(id))
  redirect("/library?q=" + encodeURIComponent(slug.replaceAll("-", " ")))
}
