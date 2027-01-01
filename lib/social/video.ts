import { fail } from "../http"

// Walk only the ISO BMFF containers we need. Ignore unknown metadata, never
// interpret a "vide" string inside user data as proof of a real video track.
function boxes(buffer: Buffer, offset = 0) {
  const result = new Map<string, Buffer[]>()
  while (offset < buffer.length) {
    if (offset + 8 > buffer.length) fail(422, "Incomplete MP4 file.")
    const length = buffer.readUInt32BE(offset)
    const type = buffer.toString("ascii", offset + 4, offset + 8)
    const header = length === 1 ? 16 : 8
    if (offset + header > buffer.length) fail(422, "Incomplete MP4 header.")
    const size = length === 1 ? Number(buffer.readBigUInt64BE(offset + 8)) : length || buffer.length - offset
    if (size < header || size > buffer.length - offset) fail(422, "Invalid MP4 file.")
    const list = result.get(type) ?? []
    if (list.length >= 1024 || result.size > 256) fail(422, "MP4 structure is too complex.")
    list.push(buffer.subarray(offset + header, offset + size))
    result.set(type, list)
    offset += size
  }
  return result
}

export function checkVideo(data: Buffer) {
  const top = boxes(data)
  const brand = top.get("ftyp")?.[0]?.toString("ascii", 0, 4)
  const movie = top.get("moov")?.[0]
  if (
    !movie ||
    !brand ||
    !/^(?:iso[m2-9]|mp4[12]|avc1|M4V )$/.test(brand) ||
    !top.get("mdat")?.some((part) => part.length > 0)
  )
    fail(422, "Choose an MP4 video.")
  for (const track of boxes(movie).get("trak") || []) {
    const media = boxes(track).get("mdia")?.[0]
    if (!media) continue
    const parts = boxes(media)
    if (parts.get("hdlr")?.[0]?.toString("ascii", 8, 12) !== "vide") continue
    const info = parts.get("minf")?.[0]
    const table = info && boxes(info).get("stbl")?.[0]
    const codecs = table && boxes(table).get("stsd")?.[0]
    if (!codecs) continue
    const avc = boxes(codecs, 8).get("avc1")?.[0]
    if (avc && avc.length >= 78 && avc.readUInt16BE(24) && avc.readUInt16BE(26) && boxes(avc, 78).has("avcC"))
      return
  }
  fail(422, "Choose an MP4 video encoded with H.264.")
}

export function videoRange(range: string, length: number) {
  const parsed = /^bytes=(\d*)-(\d*)$/.exec(range)
  if (!parsed || (!parsed[1] && !parsed[2])) return
  const start = parsed[1] ? Number(parsed[1]) : Math.max(0, length - Number(parsed[2]))
  const end = parsed[1] && parsed[2] ? Math.min(Number(parsed[2]), length - 1) : length - 1
  if (start > end || start >= length) return
  return { start, end }
}
