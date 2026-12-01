import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref } from 'vue'

const mockIsLoggedIn = ref(false)
const mockState = ref<{ profile: { isAdmin: boolean, roles: string[] } }>({ profile: { isAdmin: false, roles: [] } })
let mockOptions: Record<string, unknown> = {}

let mockLocales: string[] = []
vi.mock('#app', () => ({
  useRuntimeConfig: () => ({ public: { nuxtUiMongocampOptions: mockOptions } }),
  useNuxtApp: () => ({ $i18n: { availableLocales: mockLocales } }),
}))

vi.mock('#imports', () => ({
  useMongocampAuth: () => ({ isLoggedIn: mockIsLoggedIn }),
  useMongocampStorage: () => mockState,
}))

// must come after vi.mock — a static top-level import would resolve before the mocks are wired up
const { useMongocampRoles } = await import('../src/runtime/composables/useMongocampRoles')

beforeEach(() => {
  mockLocales = []
  mockIsLoggedIn.value = false
  mockState.value = { profile: { isAdmin: false, roles: [] } }
  mockOptions = {
    notAllowedPath: '/',
    logoutRedirectPath: '/',
    managerRoles: [],
    securedRouteParts: [],
    managementRouteParts: [],
    adminRouteParts: [],
  }
})

describe('notAllowedPath', () => {
  it('defaults to \'/\'', () => {
    const { notAllowedPath } = useMongocampRoles()
    expect(notAllowedPath).toBe('/')
  })

  it('reflects the configured value', () => {
    mockOptions.notAllowedPath = '/login'
    const { notAllowedPath } = useMongocampRoles()
    expect(notAllowedPath).toBe('/login')
  })
})

describe('logoutRedirectPath', () => {
  it('defaults to \'/\'', () => {
    const { logoutRedirectPath } = useMongocampRoles()
    expect(logoutRedirectPath).toBe('/')
  })

  it('reflects the configured value, independently of notAllowedPath', () => {
    mockOptions.notAllowedPath = '/login'
    mockOptions.logoutRedirectPath = '/goodbye'
    const { notAllowedPath, logoutRedirectPath } = useMongocampRoles()
    expect(logoutRedirectPath).toBe('/goodbye')
    expect(notAllowedPath).toBe('/login')
  })
})

describe('loginPath', () => {
  it('defaults to \'/\'', () => {
    const { loginPath } = useMongocampRoles()
    expect(loginPath).toBe('/')
  })

  it('reflects the configured value, independently of notAllowedPath', () => {
    mockOptions.loginPath = '/signin'
    mockOptions.notAllowedPath = '/denied'
    const { loginPath, notAllowedPath } = useMongocampRoles()
    expect(loginPath).toBe('/signin')
    expect(notAllowedPath).toBe('/denied')
  })

  it('is always an allowed path, even where a secured pattern covers it, so a redirect to it can never loop', () => {
    mockOptions.loginPath = '/signin'
    mockOptions.securedRouteParts = ['/**']
    const { isAllowedPathForRoute } = useMongocampRoles()
    expect(isAllowedPathForRoute('/signin')).toBe(true)
    expect(isAllowedPathForRoute('/elsewhere')).toBe(false)
  })
})

describe('logoutPath', () => {
  it('defaults to \'/logout\'', () => {
    const { logoutPath } = useMongocampRoles()
    expect(logoutPath).toBe('/logout')
  })

  it('reflects the configured value, independently of logoutRedirectPath', () => {
    mockOptions.logoutPath = '/signout'
    mockOptions.logoutRedirectPath = '/goodbye'
    const { logoutPath, logoutRedirectPath } = useMongocampRoles()
    expect(logoutPath).toBe('/signout')
    expect(logoutRedirectPath).toBe('/goodbye')
  })
})

describe('isLoggedIn', () => {
  it('passes through useMongocampAuth\'s isLoggedIn ref', () => {
    mockIsLoggedIn.value = true
    const { isLoggedIn } = useMongocampRoles()
    expect(isLoggedIn.value).toBe(true)
  })
})

describe('isAdmin', () => {
  it('reflects the stored profile\'s isAdmin flag', () => {
    mockState.value = { profile: { isAdmin: true, roles: [] } }
    const { isAdmin } = useMongocampRoles()
    expect(isAdmin.value).toBe(true)
  })

  it('defaults to false when the profile is missing', () => {
    mockState.value = { profile: undefined as unknown as { isAdmin: boolean, roles: string[] } }
    const { isAdmin } = useMongocampRoles()
    expect(isAdmin.value).toBe(false)
  })
})

describe('isManager', () => {
  it('is true when the profile has a role listed in managerRoles', () => {
    mockOptions.managerRoles = ['editor', 'support']
    mockState.value = { profile: { isAdmin: false, roles: ['support'] } }
    const { isManager } = useMongocampRoles()
    expect(isManager.value).toBe(true)
  })

  it('is false when no profile role matches managerRoles', () => {
    mockOptions.managerRoles = ['editor', 'support']
    mockState.value = { profile: { isAdmin: false, roles: ['viewer'] } }
    const { isManager } = useMongocampRoles()
    expect(isManager.value).toBe(false)
  })

  it('is true for an admin even when managerRoles is empty or unmatched', () => {
    mockState.value = { profile: { isAdmin: true, roles: [] } }
    const { isManager } = useMongocampRoles()
    expect(isManager.value).toBe(true)
  })
})

describe('isAllowedPathForRoute', () => {
  it('allows any route when no route parts are configured', () => {
    const { isAllowedPathForRoute } = useMongocampRoles()
    expect(isAllowedPathForRoute('/secured/admin/users')).toBe(true)
  })

  it('blocks a secured route when not logged in', () => {
    mockOptions.securedRouteParts = ['/secured/**']
    const { isAllowedPathForRoute } = useMongocampRoles()
    expect(isAllowedPathForRoute('/secured/account')).toBe(false)
  })

  it('allows a secured route once logged in', () => {
    mockOptions.securedRouteParts = ['/secured/**']
    mockIsLoggedIn.value = true
    const { isAllowedPathForRoute } = useMongocampRoles()
    expect(isAllowedPathForRoute('/secured/account')).toBe(true)
  })

  it('blocks the bare directory route itself (no trailing slash), not just its nested pages', () => {
    // minimatch's `**` requires at least one more path segment after the trailing `/`,
    // so `/secured/**` alone would not match `/secured` (the directory's own index route)
    mockOptions.securedRouteParts = ['/secured/**']
    const { isAllowedPathForRoute } = useMongocampRoles()
    expect(isAllowedPathForRoute('/secured')).toBe(false)
  })

  it('allows the bare directory route once logged in', () => {
    mockOptions.securedRouteParts = ['/secured/**']
    mockIsLoggedIn.value = true
    const { isAllowedPathForRoute } = useMongocampRoles()
    expect(isAllowedPathForRoute('/secured')).toBe(true)
  })

  it('blocks a management route for a logged-in non-manager', () => {
    mockOptions.managementRouteParts = ['/secured/manage/**']
    mockIsLoggedIn.value = true
    const { isAllowedPathForRoute } = useMongocampRoles()
    expect(isAllowedPathForRoute('/secured/manage/reports')).toBe(false)
  })

  it('allows a management route for a manager', () => {
    mockOptions.managementRouteParts = ['/secured/manage/**']
    mockOptions.managerRoles = ['support']
    mockIsLoggedIn.value = true
    mockState.value = { profile: { isAdmin: false, roles: ['support'] } }
    const { isAllowedPathForRoute } = useMongocampRoles()
    expect(isAllowedPathForRoute('/secured/manage/reports')).toBe(true)
  })

  it('blocks an admin route for a logged-in non-admin', () => {
    mockOptions.adminRouteParts = ['/secured/admin/**']
    mockIsLoggedIn.value = true
    const { isAllowedPathForRoute } = useMongocampRoles()
    expect(isAllowedPathForRoute('/secured/admin/users')).toBe(false)
  })

  it('allows an admin route for an admin', () => {
    mockOptions.adminRouteParts = ['/secured/admin/**']
    mockIsLoggedIn.value = true
    mockState.value = { profile: { isAdmin: true, roles: [] } }
    const { isAllowedPathForRoute } = useMongocampRoles()
    expect(isAllowedPathForRoute('/secured/admin/users')).toBe(true)
  })

  it('blocks an admin route for a not-logged-in user via the secured check first', () => {
    mockOptions.securedRouteParts = ['/secured/**']
    mockOptions.adminRouteParts = ['/secured/admin/**']
    const { isAllowedPathForRoute } = useMongocampRoles()
    expect(isAllowedPathForRoute('/secured/admin/users')).toBe(false)
  })

  it('allows an unrelated public route regardless of login state', () => {
    mockOptions.securedRouteParts = ['/secured/**']
    mockOptions.adminRouteParts = ['/secured/admin/**']
    const { isAllowedPathForRoute } = useMongocampRoles()
    expect(isAllowedPathForRoute('/')).toBe(true)
  })

  it('always allows notAllowedPath, even when it also matches a secured/admin pattern', () => {
    // proves the middleware's own redirect target can never itself trigger another redirect
    mockOptions.notAllowedPath = '/secured/admin/login'
    mockOptions.securedRouteParts = ['/secured/**']
    mockOptions.adminRouteParts = ['/secured/admin/**']
    const { isAllowedPathForRoute } = useMongocampRoles()
    expect(isAllowedPathForRoute('/secured/admin/login')).toBe(true)
  })

  it('allows the default notAllowedPath (\'/\') even when securedRouteParts covers every route', () => {
    // securedRouteParts: ['/**'] is the most restrictive possible config — everything is
    // secured, including '/' itself — yet the default redirect target must stay reachable
    mockOptions.securedRouteParts = ['/**']
    const { isAllowedPathForRoute } = useMongocampRoles()
    expect(isAllowedPathForRoute('/')).toBe(true)
  })

  it('always allows logoutRedirectPath, even when it also matches a secured/admin pattern', () => {
    // proves the middleware's own post-logout redirect target can never itself trigger
    // another redirect, mirroring the notAllowedPath guarantee above
    mockOptions.logoutRedirectPath = '/secured/admin/goodbye'
    mockOptions.securedRouteParts = ['/secured/**']
    mockOptions.adminRouteParts = ['/secured/admin/**']
    const { isAllowedPathForRoute } = useMongocampRoles()
    expect(isAllowedPathForRoute('/secured/admin/goodbye')).toBe(true)
  })
})

describe('canSeeAdmin / canSeeManagement', () => {
  it('follow isAdmin / isManager in session mode', () => {
    mockOptions.managerRoles = ['manager']
    expect(useMongocampRoles().canSeeAdmin.value).toBe(false)
    expect(useMongocampRoles().canSeeManagement.value).toBe(false)

    mockState.value = { profile: { isAdmin: false, roles: ['manager'] } }
    expect(useMongocampRoles().canSeeAdmin.value).toBe(false)
    expect(useMongocampRoles().canSeeManagement.value).toBe(true)

    mockState.value = { profile: { isAdmin: true, roles: [] } }
    expect(useMongocampRoles().canSeeAdmin.value).toBe(true)
    expect(useMongocampRoles().canSeeManagement.value).toBe(true)
  })

  it('are true in server proxy mode, where there is no profile — while isAdmin / isManager stay false', () => {
    mockOptions.useServerProxy = true
    const { isProxyMode, canSeeAdmin, canSeeManagement, isAdmin, isManager } = useMongocampRoles()

    expect(isProxyMode).toBe(true)
    expect(canSeeAdmin.value).toBe(true)
    expect(canSeeManagement.value).toBe(true)
    expect(isAdmin.value).toBe(false)
    expect(isManager.value).toBe(false)
  })

  it('do not unlock a route in proxy mode — the route check keeps using the profile', () => {
    mockOptions.useServerProxy = true
    mockOptions.adminRouteParts = ['/admin/**']
    mockIsLoggedIn.value = true

    expect(useMongocampRoles().isAllowedPathForRoute('/admin/users')).toBe(false)
  })

  it('isProxyMode is false by default', () => {
    expect(useMongocampRoles().isProxyMode).toBe(false)
  })
})

describe('locale-prefixed routes (@nuxtjs/i18n prefix strategies)', () => {
  beforeEach(() => {
    mockLocales = ['en', 'de']
    mockOptions.notAllowedPath = '/login'
    mockOptions.loginPath = '/login'
    mockOptions.logoutPath = '/logout'
    mockOptions.securedRouteParts = ['/secured/**']
    mockOptions.managementRouteParts = ['/secured/manage/**']
    mockOptions.adminRouteParts = ['/secured/admin/**']
  })

  it('guards /de/… like the plain route', () => {
    const { isAllowedPathForRoute } = useMongocampRoles()
    for (const route of ['/de/secured', '/de/secured/account', '/en/secured/admin/users']) expect(isAllowedPathForRoute(route), route).toBe(false)
  })

  it('applies the manager and admin tiers behind the prefix', () => {
    mockIsLoggedIn.value = true
    const { isAllowedPathForRoute } = useMongocampRoles()
    expect(isAllowedPathForRoute('/de/secured')).toBe(true)
    expect(isAllowedPathForRoute('/de/secured/manage')).toBe(false)
    expect(isAllowedPathForRoute('/de/secured/admin')).toBe(false)
  })

  it('keeps the redirect targets reachable under a prefix', () => {
    mockOptions.securedRouteParts = ['/secured/**', '/login']
    const { isAllowedPathForRoute } = useMongocampRoles()
    expect(isAllowedPathForRoute('/de/login')).toBe(true)
    expect(isAllowedPathForRoute('/de')).toBe(true)
  })

  it('still honours a pattern that names the prefix itself', () => {
    mockOptions.securedRouteParts = ['/de/intern/**']
    const { isAllowedPathForRoute } = useMongocampRoles()
    expect(isAllowedPathForRoute('/de/intern/x')).toBe(false)
    expect(isAllowedPathForRoute('/intern/x')).toBe(true)
  })

  it('strips only a known locale code as a whole segment', () => {
    const { isAllowedPathForRoute } = useMongocampRoles()
    expect(isAllowedPathForRoute('/fr/secured')).toBe(true)
    expect(isAllowedPathForRoute('/design/secured')).toBe(true)
  })

  it('treats /de/logout as the logout route', () => {
    const { isLogoutRoute } = useMongocampRoles()
    expect(isLogoutRoute('/logout')).toBe(true)
    expect(isLogoutRoute('/de/logout')).toBe(true)
    expect(isLogoutRoute('/de/logouts')).toBe(false)
  })
})
