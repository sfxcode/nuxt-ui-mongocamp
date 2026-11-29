// The end marker of a streamed export (`trailer=true`, server 2.2). The server sends `200` before the first document, so a
// stream that fails midway still looks successful; its last line says how it ended:
//   NDJSON  {"$end":true,"count":n}  |  {"$error":"…"}
//   CSV     # end n                  |  # error …
// A file without either marker was cut off (the connection dropped).

export interface ExportTrailer {
  /** Documents the server wrote — only for a complete file (an end marker). */
  count?: number
  /** The last line was a marker (end or error); `cut` is then where the file without it ends. */
  marker: boolean
  /** Byte offset of the marker line: `blob.slice(0, cut)` is the file without it. */
  cut: number
}

// an error message can be long, but never this long
const TAIL_BYTES = 64 * 1024

function parseMarker(line: string, format: 'ndjson' | 'csv'): { marker: boolean, count?: number } {
  if (format === 'csv') {
    const end = /^# end (\d+)$/.exec(line)
    if (end) return { marker: true, count: Number(end[1]) }
    return { marker: line.startsWith('# error') }
  }
  if (!line.startsWith('{"$')) return { marker: false }
  try {
    const parsed = JSON.parse(line) as Record<string, unknown>
    if (parsed.$end === true && Number.isSafeInteger(parsed.count)) return { marker: true, count: parsed.count as number }
    return { marker: typeof parsed.$error === 'string' }
  }
  catch {
    return { marker: false }
  }
}

/** Reads the marker from the end of an NDJSON or CSV export; only the last bytes are read. */
export async function readExportTrailer(blob: Blob, format: 'ndjson' | 'csv'): Promise<ExportTrailer> {
  const start = Math.max(0, blob.size - TAIL_BYTES)
  const tail = new Uint8Array(await blob.slice(start).arrayBuffer())
  let end = tail.length
  while (end > 0 && (tail[end - 1] === 10 || tail[end - 1] === 13)) end--
  if (end === 0) return { marker: false, cut: blob.size }
  const lineStart = tail.lastIndexOf(10, end - 1) + 1
  if (lineStart === 0 && start > 0) return { marker: false, cut: blob.size }
  const line = new TextDecoder().decode(tail.subarray(lineStart, end))
  const { marker, count } = parseMarker(line, format)
  return marker ? { marker, count, cut: start + lineStart } : { marker: false, cut: blob.size }
}
