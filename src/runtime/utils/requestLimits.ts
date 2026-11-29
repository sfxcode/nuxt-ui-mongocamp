// A filter that travels in the query string makes the URL long: the bucket file list, and the app's own link to the aggregate
// page (`?filter=`). Count, export and aggregate take the filter in the request body since server 2.2, so they need no limit.
// MongoCamp server 2.0 took a 7 882-character URL (2026-11-29); proxies in front of a server often stop near 8 KB for the
// request line, and a refusal there can come without CORS headers — an opaque network failure in the browser. The
// URL-encoded filter therefore gets a budget below that, leaving room for the server URL, the path and the other parameters.
// (The document search POSTs its filter too.)
export const MAX_ENCODED_FILTER_LENGTH = 6000

export function isFilterTooLong(filter: string | undefined): boolean {
  return filter !== undefined && encodeURIComponent(filter).length > MAX_ENCODED_FILTER_LENGTH
}
