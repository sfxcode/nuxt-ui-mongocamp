// Signed file links (server 2.11, `POST …/buckets/{b}/files/{id}/link`): the server answers `url` relative to the API
// (`/files/signed/<token>`); a link to share must be absolute. Pure: no Nuxt/Vue imports.

/** The durations offered for a link, in seconds (the server's maximum, `FILE_LINK_MAX_DURATION`, is 7 days by default). */
export const LINK_DURATIONS = [15 * 60, 60 * 60, 24 * 60 * 60, 7 * 24 * 60 * 60] as const

/**
 * The absolute address of a signed link: `url` as the server answered it, after the API's base (`/api/mongocamp-server`
 * embedded, `https://camp.example.com` external, the proxy route in proxy mode), resolved against the page's origin when
 * the base is relative. An absolute `url` is kept.
 */
export function signedLinkUrl(url: string, base: string | undefined, origin: string): string {
  if (/^https?:\/\//i.test(url)) return url
  const prefix = (base ?? '').replace(/\/+$/, '')
  const path = `${prefix}${url.startsWith('/') ? '' : '/'}${url}`
  return /^https?:\/\//i.test(prefix) ? path : new URL(path, origin).toString()
}
