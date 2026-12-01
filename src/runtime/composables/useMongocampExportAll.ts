import { useMongocampClientApi } from '#imports'
import { downloadBlob } from '../utils/exportRows'
import { EXPORT_MIME_TYPES, exportFilename } from '../utils/exportDocuments'
import type { ExportFormat } from '../utils/exportDocuments'
import { readExportTrailer } from '../utils/exportTrailer'
import { createJsonArrayCounter } from '../utils/jsonArrayCounter'
import type { JsonArrayCounter } from '../utils/jsonArrayCounter'

export interface ExportCollectionOptions {
  collection: string
  format: ExportFormat
  /** Lucene filter: export only the documents that match (the current filter of a table). Sent in the request body (server 2.2), so any length. */
  filter?: string
  /** Match the wildcards of `filter` without regard to case (server 2.0 matches them case-sensitively otherwise). */
  filterCaseInsensitive?: boolean
  sort?: string[]
  /** Limit the fields; for a CSV they are also its columns, in this order (default: the fields of the first 1 000 documents). */
  projection?: string[]
  /** CSV columns in this order — the same as `projection`, kept for the old name. */
  columns?: string[]
  /** Stop after this many documents (`limit`); default: all. */
  maxRows?: number
  /** Server 2.3, a soft-delete collection: export the deleted documents too (needs the administrate grant). */
  withDeleted?: boolean
  /**
   * Server 2.4: declared references to expand (the referenced documents in place of their ids) — JSON and NDJSON only;
   * ignored for CSV, which the server cannot expand. An expanded file is for reading, not for a re-import.
   */
  expand?: string[]
  /**
   * JSON/NDJSON only: `relaxed` (default) is readable and keeps ids, dates, big integers, decimals and date-like text, but a
   * re-import stores every whole number as Int64; `canonical` wraps every number too, so a re-import keeps Int32/Int64/Double
   * exactly (larger files). Ignored for CSV, which stays plain.
   */
  extendedJson?: 'relaxed' | 'canonical'
  /** How many documents the caller expects (the count of the filter): the document count of a complete JSON file (NDJSON and CSV report their own). */
  expected?: number
  /** After every chunk of the stream. */
  onProgress?: (progress: ExportProgress) => void
  /** Aborting rejects with an `AbortError`; nothing is downloaded. */
  signal?: AbortSignal
  /** File name; default `<collection>-<yyyymmdd>-<hhmm>.<format>`. */
  filename?: string
  /** Hand the file to the browser as a download (default `true`). `false` only returns the blob. */
  download?: boolean
}

export interface ExportProgress {
  /** Bytes received so far. */
  bytes: number
  /** Lines received so far (NDJSON: documents; CSV: documents + the header, unless a value holds a line break). */
  lines: number
}

export interface ExportResult {
  blob: Blob
  filename: string
  mimeType: string
  format: ExportFormat
  bytes: number
  /** Documents in the file: exact for NDJSON and CSV (the server's end marker); for JSON the expected count when the file is complete. */
  documents?: number
  /**
   * The file is **cut short**: the server ends a stream that fails midway with a normal `200`, so the file is checked — JSON
   * must end with `]`, NDJSON and CSV must end with the server's end marker (`trailer=true`, server 2.2; the marker itself is
   * removed from the file). Tell the user.
   */
  incomplete: boolean
  /**
   * `EXPORT_MAX_DOCUMENTS`: the server stopped at its limit. NDJSON/CSV: the end marker says so (server 2.6). JSON has no
   * marker: the header `x-export-max-documents` is set and the file holds exactly that many documents while more were
   * expected (without `expected`, a file at the limit counts as capped — it may be).
   */
  capped: boolean
}

// Counts bytes and line breaks while the stream passes; nothing is held here (the Blob behind `new Response(stream)` is the
// browser's own storage, which can live on disk).
function countingStream(onProgress: ((progress: ExportProgress) => void) | undefined, elements?: JsonArrayCounter) {
  const state = { bytes: 0, newlines: 0, last: 0 }
  const stream = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      elements?.push(chunk)
      state.bytes += chunk.length
      for (const byte of chunk) if (byte === 10) state.newlines++
      if (chunk.length > 0) state.last = chunk[chunk.length - 1]!
      onProgress?.({ bytes: state.bytes, lines: state.newlines + (state.last !== 10 && state.bytes > 0 ? 1 : 0) })
      controller.enqueue(chunk)
    },
  })
  return { stream, state }
}

/**
 * Exports a whole collection, or every document matching a filter, as JSON, NDJSON or CSV — not just the rows on screen.
 * The server streams the file (`POST …/documents/export`, server 2.2: filter, sort, projection and limit in the body): there is no document cap and the browser never parses
 * a document. JSON and NDJSON files are relaxed Extended JSON (`{ "$oid" }`, `{ "$date" }`, `{ "$numberLong" }`, …), so they go
 * back in through the importer with every type; CSV stays plain text (an integer beyond 2^53 keeps every digit).
 * The file ends up in a `Blob` (the browser may keep it on disk) and is handed to the browser as a download.
 */
export function useMongocampExportAll() {
  const { documentApi } = useMongocampClientApi()

  async function exportCollection(options: ExportCollectionOptions): Promise<ExportResult> {
    const { collection, format, download = true } = options
    const projection = options.projection?.length ? options.projection : options.columns?.length ? options.columns : undefined
    const filter = options.filter?.trim() ? options.filter : undefined
    const response = await documentApi.exportDocumentsByBodyRaw({
      collectionName: collection,
      exportRequest: {
        filter,
        sort: options.sort?.length ? options.sort : undefined,
        projection,
        limit: options.maxRows,
        ...(format !== 'csv' && options.expand?.length ? { expand: [...options.expand] } : {}),
      },
      format,
      filterCaseInsensitive: filter ? options.filterCaseInsensitive : undefined,
      ...(options.withDeleted ? { withDeleted: true } : {}),
      // CSV is plain unless a format is asked for; the JSON formats keep their types
      extendedJson: format === 'csv' ? undefined : (options.extendedJson ?? 'relaxed'),
      // an end (or error) marker as the last line, so a cut-off file can be told from a complete one; JSON has its `]`
      trailer: format === 'json' ? undefined : true,
    }, options.signal ? { signal: options.signal } : undefined)

    const mimeType = EXPORT_MIME_TYPES[format]
    // JSON has no end marker: its documents are counted while the stream passes
    const elements = format === 'json' ? createJsonArrayCounter() : undefined
    const { stream } = countingStream(options.onProgress, elements)
    const body = response.raw.body
    const received = body
      ? await new Response(body.pipeThrough(stream), { headers: { 'content-type': mimeType } }).blob()
      : await response.raw.blob()

    let blob = received
    let incomplete: boolean
    let documents: number | undefined
    let capped: boolean
    const wanted = options.expected === undefined ? undefined : Math.min(options.expected, options.maxRows ?? Infinity)
    if (format === 'json') {
      incomplete = !(await blob.slice(Math.max(0, blob.size - 8)).text()).trimEnd().endsWith(']')
      if (!incomplete) documents = body ? elements!.count : wanted
      const limit = Number(response.raw.headers.get('x-export-max-documents') ?? Number.NaN)
      capped = !incomplete && Number.isInteger(limit) && documents === limit && (wanted === undefined || wanted > limit)
    }
    else {
      // the marker line never reaches the user's file: a re-import would read it as a document (NDJSON) or a row (CSV)
      const trailer = await readExportTrailer(received, format)
      blob = trailer.marker ? received.slice(0, trailer.cut, mimeType) : received
      incomplete = trailer.count === undefined
      documents = trailer.count
      capped = trailer.capped === true
    }
    const bytes = blob.size

    const filename = options.filename ?? exportFilename(collection, format)
    if (download) downloadBlob(filename, blob)
    return { blob, filename, mimeType, format, bytes, documents, incomplete, capped }
  }

  return { exportCollection }
}
