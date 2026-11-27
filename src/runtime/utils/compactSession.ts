/**
 * Module option `compactSession`: what of the user profile goes into the session cookie. `@sfxcode/nuxt-mongocamp-server`
 * stores the whole `userProfile` of a login or token refresh — grants and the API key included — so a user with many
 * grants pushes the cookie past the browser's ~4 KB limit and the login silently fails. The module itself never reads
 * grants from the session (`useMongocampPermissions` asks the server), so the cookie only needs who the user is.
 */
export interface CompactProfile {
  user: string
  isAdmin: boolean
  roles?: string[]
}

const KEPT = new Set(['user', 'isAdmin', 'roles'])

/** The compact profile, or `undefined` when the stored one is already compact (or missing) and nothing needs writing. */
export function compactProfile(profile: unknown): CompactProfile | undefined {
  if (!profile || typeof profile !== 'object') return undefined
  const p = profile as Record<string, unknown>
  if (Object.keys(p).every(key => KEPT.has(key))) return undefined
  const roles = Array.isArray(p.roles) ? p.roles.filter((r): r is string => typeof r === 'string') : undefined
  return {
    user: typeof p.user === 'string' ? p.user : '',
    isAdmin: p.isAdmin === true,
    ...(roles ? { roles } : {}),
  }
}
