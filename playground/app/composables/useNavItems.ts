import type { NavigationMenuItem } from '@nuxt/ui'

// The module's own pages come from `useMongocampNavigation()` (role-aware, translated, built on the `paths` option); the
// playground adds its manager page, and — since its collection pages are outside the admin area (`paths` in
// nuxt.config.ts) — a Collections entry for signed-in users who are not administrators (the module shows it to admins only).
export function useNavItems() {
  const { menu } = useMongocampNavigation()
  const { canSeeAdmin, canSeeManagement, isLoggedIn } = useMongocampRoles()
  const paths = useMongocampPaths()
  const { t } = useI18n()

  return computed<NavigationMenuItem[][]>(() => {
    const [main = [], ...admin] = menu.value
    return [
      [
        ...main,
        ...(!canSeeAdmin.value && isLoggedIn.value ? [{ label: t('nuxtUiMongocamp.navigation.collections'), icon: 'i-lucide-database', to: paths.collections }] : []),
        ...(canSeeManagement.value ? [{ label: 'Manager', icon: 'i-lucide-briefcase', to: '/secured/manager' }] : []),
      ],
      ...admin,
    ]
  })
}
