// @nuxtjs/i18n's default strategy (`prefix_except_default`) serves every page a second time under `/<code>/…` — so a
// route rule written as `/secured/**` must also hold for `/de/secured/…`. Returns the path without a leading locale code,
// or the path itself when it has none.
export function withoutLocalePrefix(path: string, localeCodes: readonly string[]): string {
  for (const code of localeCodes) {
    if (!code) continue
    if (path === `/${code}`) return '/'
    if (path.startsWith(`/${code}/`)) return path.slice(code.length + 1)
  }
  return path
}
