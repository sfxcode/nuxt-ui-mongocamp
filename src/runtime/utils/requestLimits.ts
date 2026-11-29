// A filter that travels in the query string (aggregate `?filter=`, export, count, the bucket file list) makes the URL long.
// MongoCamp server 2.0 took a 7 882-character URL (2026-11-29); proxies in front of a server often stop near 8 KB for the
// request line, and a refusal there can come without CORS headers — an opaque network failure in the browser. The
// URL-encoded filter therefore gets a budget below that, leaving room for the server URL, the path and the other parameters.
// (The document list itself POSTs its filter, so it has no such limit.)
export const MAX_ENCODED_FILTER_LENGTH = 6000

export function isFilterTooLong(filter: string | undefined): boolean {
  return filter !== undefined && encodeURIComponent(filter).length > MAX_ENCODED_FILTER_LENGTH
}
