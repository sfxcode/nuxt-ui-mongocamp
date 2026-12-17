import { existsSync } from 'node:fs'
import { defineNuxtModule, addPlugin, addComponentsDir, createResolver, addImportsDir, addServerHandler } from '@nuxt/kit'
import type { ModuleDependencies } from '@nuxt/schema'
import { defu } from 'defu'
import { consola } from 'consola'
import { optionWarnings } from './optionWarnings'
import { defaultFormkitConfigFile } from './formkitConfig'
import type { MongocampPaths } from './runtime/utils/paths'
import { DEFAULT_UI, uiClassNames } from './runtime/utils/uiTheme'
import type { MongocampUiThemeInput } from './runtime/utils/uiTheme'

// Computed at the top level (needs only `import.meta.url`, not a Nuxt/setup context) so the
// same absolute paths can be used both in the static `moduleDependencies` config below (for
// `@nuxtjs/i18n`'s `langDir`) and inside `setup()`.
const { resolve } = createResolver(import.meta.url)
const runtimeDir = resolve('./runtime')

// The app's own `formkit.config.*` wins; without one the module's default config is loaded, so the
// forms of the module's components work without any FormKit setup in the app.
function formkitDefaults(rootDir: string, configuredFile: string | undefined): { configFile?: string } {
  const configFile = defaultFormkitConfigFile(rootDir, configuredFile, resolve(runtimeDir, 'formkit.config'), existsSync)
  return configFile ? { configFile } : {}
}

// Module options TypeScript interface definition

export interface ModuleOptions {

  useGlobalAuthMiddleware?: boolean

  /**
   * Path the global auth middleware navigates to when a route is not allowed
   * (not logged in, or logged in without the required role) — e.g. '/login'.
   * Always treated as allowed by the middleware itself, so it can never cause a redirect loop.
   */
  notAllowedPath?: string

  /**
   * Path the global auth middleware navigates to after `/logout` — e.g. '/goodbye'.
   * Always treated as allowed by the middleware itself, so it can never cause a redirect loop.
   */
  logoutRedirectPath?: string

  /**
   * Path that triggers logout when navigated to — e.g. '/signout'. Always treated as allowed
   * by the middleware itself, so it can never cause a redirect loop.
   */
  logoutPath?: string

  /**
   * Opt-in dead-session guard: a route middleware that clears a session whose token says it has
   * expired (the JWT `exp`, never verified) and sends the user to `loginPath` when the route they
   * asked for needs a login. An unreadable token is never treated as expired. No effect in
   * server proxy mode (there is no login).
   */
  sessionGuard?: boolean

  /**
   * Opt-in, on top of `sessionGuard`: also ask the server (`GET /auth/authenticated`) whether a token that
   * still looks valid is accepted, so a session invalidated server-side (e.g. by a logout elsewhere) is
   * cleared on navigation instead of on the first failing request. One extra request per navigation, at most
   * once per 30 s per token; only a readable 401 counts, a network failure never logs anyone out. Needs
   * `sessionGuard`; no effect in server proxy mode.
   */
  sessionGuardVerify?: boolean

  /**
   * Opt-in for apps that keep working without a network (e.g. an installable PWA with its own local data):
   * - `useMongocampConnection()` is kept current in the browser (online / offline / server unreachable, with retries);
   * - the session guard clears a session only while the server can be reached, so an expired token never logs the
   *   user out while offline (nothing could renew it; the next navigation after the server is back decides);
   * - the server version (`$mongocampVersion`) loads in the background with a timeout and never holds up the start.
   * Default false.
   */
  offline?: boolean

  /**
   * Opt-in: keep only `user`, `isAdmin` and `roles` of the user profile in the session cookie. Without it the cookie holds
   * the whole profile of the last login or token refresh — every grant and the API key — and a user with many grants
   * exceeds the browser's ~4 KB cookie limit, so the login silently fails. The module reads grants from the server
   * (`useMongocampPermissions`), never from the session; only `useMongocampAuth().userGrants` of
   * `@sfxcode/nuxt-mongocamp-server` comes back empty with it. A larger cookie from before is shrunk on the next start.
   * Default false.
   */
  compactSession?: boolean

  /**
   * Path the session guard navigates to after clearing an expired session — e.g. '/login'. Always
   * treated as allowed by the middleware itself, so it can never cause a redirect loop.
   */
  loginPath?: string

  /**
   * Roles with management access
   */
  managerRoles: string[]

  /**
   * Routes that can only be accessed if the user is logged in
   */
  securedRouteParts: string[]

  /**
   * Routes that can only be accessed by manager users
   */
  managementRouteParts: string[]

  /**
   * Routes that can only be accessed by admin users
   */
  adminRouteParts: string[]

  /**
   * Opt-in "server proxy" auth mode: the browser calls a local Nuxt server
   * route instead of MongoCamp directly, which forwards the request with
   * the MongoCamp api key (the dependency's own `mongocamp.apiKey` option)
   * injected server-side. There is no login/session in this mode, so it is
   * not meant to be combined with `useGlobalAuthMiddleware`'s route protection.
   */
  useServerProxy?: boolean

  /**
   * Local route prefix the proxy listens on when `useServerProxy` is enabled.
   */
  serverProxyPath?: string

  /**
   * Base routes of the app's MongoCamp pages. Every `*Path` prop of the components falls back to
   * these (and `useMongocampPaths()` returns them), so an app with other routes sets them once
   * instead of a prop per component. Keys: `home`, `account`, `collections`, `buckets`, `users`,
   * `roles`, `permissions`, `jobs`, `databases`, `overview`, `server`, `settings`; a key left out
   * keeps its default (`/secured`, `/secured/account`, `/secured/admin/<key>`).
   */
  paths?: Partial<MongocampPaths>

  /**
   * Load the module's default styles for FormKit's label, help text, validation message and form
   * spacing (`runtime/assets/formkit.css`, built on Nuxt UI's `--ui-*` tokens). It is loaded before
   * the app's own stylesheets, so any rule of the app overrides it. Default `true`.
   */
  formkitStyles?: boolean
}

export interface ModulePublicRuntimeConfig {
  nuxtUiMongocampOptions: ModuleOptions
}

// `app.config.ts` key of the module's look (`useMongocampUi()`, docs/guide/theming.md). Every field is optional;
// what an app leaves out keeps the default.
declare module '@nuxt/schema' {
  interface AppConfigInput {
    nuxtUiMongocamp?: {
      ui?: MongocampUiThemeInput
    }
  }
}

export default defineNuxtModule<ModuleOptions>({
  meta: {
    name: 'nuxt-ui-mongocamp',
    configKey: 'nuxtUiMongocamp',
    compatibility: {
      nuxt: '>=3.16.0',
    },
  },
  // Default configuration options of the Nuxt module
  defaults: {
    useGlobalAuthMiddleware: false,
    notAllowedPath: '/',
    logoutRedirectPath: '/',
    logoutPath: '/logout',
    sessionGuard: false,
    sessionGuardVerify: false,
    offline: false,
    compactSession: false,
    loginPath: '/',
    managerRoles: [],
    securedRouteParts: [],
    managementRouteParts: [],
    adminRouteParts: [],
    useServerProxy: false,
    serverProxyPath: '/api/_mongocamp',
    formkitStyles: true,
    // `paths` has no entry here: `useMongocampPaths()` fills in the defaults at runtime (`utils/paths.ts`).
  },

  // A function, not an object: the FormKit entry depends on the app (does it bring its own config?).
  // It has to be decided here — `@formkit/nuxt` is set up before this module's `setup()` runs, the
  // same ordering trap as the i18n locales below.
  moduleDependencies: (nuxt): ModuleDependencies => ({
    '@nuxt/ui': {},
    'unocss-nuxt-ui': {},
    '@formkit/nuxt': {
      defaults: formkitDefaults(nuxt.options.rootDir, (nuxt.options as { formkit?: { configFile?: string } }).formkit?.configFile),
    },
    '@sfxcode/nuxt-ui-formkit': {},
    '@sfxcode/nuxt-mongocamp-server': {
      defaults: {
        paginationSize: 500,
        refreshToken: true,
        // no own interval: the dependency's default (30 s since server 3.5; the refresh pauses in hidden tabs)
      },
    },
    // English (default) and German translations for every string this module's own
    // components render. Registered as a moduleDependency (like @nuxt/ui) rather than left
    // optional, since the components ship no non-translated fallback markup. Only flat,
    // top-level options (like `defaultLocale`) actually merge through this `defaults` field —
    // `locales`/`langDir` need the `i18n:registerModule` hook in setup() below instead, since
    // they're resolved through @nuxtjs/i18n's own multi-layer locale-merging logic, not a
    // plain defu merge.
    '@nuxtjs/i18n': {
      defaults: {
        defaultLocale: 'en',
      },
    },
  }),
  setup(options, nuxt) {
    // Normalized once here so the build-time route registered below and the runtime-config
    // value the handler reads at request time can never desync over a trailing slash.
    options.serverProxyPath = (options.serverProxyPath ?? '/api/_mongocamp').replace(/\/+$/, '') || '/api/_mongocamp'

    // Expose the module options in the public runtime config.
    nuxt.options.runtimeConfig.public.nuxtUiMongocampOptions = defu(
      nuxt.options.runtimeConfig.public.nuxtUiMongocampOptions,
      options,
    )

    // @nuxtjs/i18n's own module setup reads `nuxt.options.i18n` before this module's setup()
    // runs (moduleDependencies install first), so mutating it directly here is too late to
    // register locale files — `i18n:registerModule` is the hook it exposes specifically for
    // other modules to contribute their own translations into the merged locale registry.
    nuxt.hook('i18n:registerModule', (register) => {
      register({
        langDir: resolve(runtimeDir, 'locales'),
        locales: [
          { code: 'en', file: 'en.json' },
          { code: 'de', file: 'de.json' },
        ],
      })
    })

    for (const warning of optionWarnings(options)) consola.warn(warning)

    // Defaults of the module's look; an app's `app.config.ts` is merged over them by Nuxt (deeply, so a
    // partial role keeps the other fields). `useMongocampUi()` re-checks the merged value.
    const appConfig = nuxt.options.appConfig as Record<string, unknown>
    appConfig.nuxtUiMongocamp = defu(appConfig.nuxtUiMongocamp as object | undefined, { ui: structuredClone(DEFAULT_UI) })
    // UnoCSS never scans utils/uiTheme.ts, so the default role classes (dialog widths) go on its safelist (called at
    // build:before, after every module's setup). An app's own classes in app.config.ts are scanned anyway.
    // the hook is @unocss/nuxt's (a dependency of unocss-nuxt-ui), so its name is not in this module's NuxtHooks type
    const onUnoConfig = nuxt.hook.bind(nuxt) as unknown as (name: string, run: (config: { safelist?: unknown }) => void) => void
    onUnoConfig('unocss:config', (config) => {
      const current = Array.isArray(config.safelist) ? config.safelist : config.safelist === undefined ? [] : [config.safelist]
      config.safelist = [...current, ...uiClassNames(DEFAULT_UI)]
    })

    // First in the list, so every stylesheet of the app overrides it
    if (options.formkitStyles) nuxt.options.css.unshift(resolve(runtimeDir, 'assets/formkit.css'))

    // Do not add the extension since the `.ts` will be transpiled to `.mjs` after `npm run prepack`
    addPlugin(resolve(runtimeDir, 'plugin'))

    addComponentsDir({ path: resolve(runtimeDir, 'components') })

    addImportsDir(resolve(runtimeDir, 'composables'))

    // Registered unconditionally, same as the global-auth middleware: the handler itself
    // reads `useServerProxy` at request time and 404s when the option is off.
    addServerHandler({
      route: `${options.serverProxyPath}/**`,
      handler: resolve(runtimeDir, 'server/handlers/mongocampProxy'),
    })
  },
})
