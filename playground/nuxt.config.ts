import NuxtUIMongocamp from '..'

export default defineNuxtConfig({
  modules: [
    NuxtUIMongocamp,
  ],
  ssr: false,
  devtools: { enabled: true },
  // Own icon: without one the browser shows whatever it cached for localhost:3000 (another app's)
  app: {
    head: {
      link: [{ rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' }],
    },
  },
  // The admin of .env, created in the embedded database by server/plugins/mongocamp-admin.ts (server only)
  runtimeConfig: {
    playgroundAdmin: {
      userId: process.env.MONGOCAMP_ADMIN_USER ?? '',
      password: process.env.MONGOCAMP_ADMIN_PASSWORD ?? '',
    },
  },
  compatibilityDate: 'latest',
  vite: {
    optimizeDeps: {
      include: [
        '@formkit/addons',
        '@formkit/core',
        '@formkit/i18n',
        '@nuxt/devtools > @vitejs/devtools-kit/client',
        '@nuxt/devtools > @vue/devtools-core',
        '@nuxt/devtools > @vue/devtools-kit',
        '@nuxt/devtools > error-stack-parser-es',
        '@nuxt/devtools > vite-plugin-vue-tracer/client/overlay',
        'tailwindcss/colors',
      ],
    },
  },
  // Locale switching (AppHeader) must not add a /de prefix, or the /secured/** route guards below
  // would stop matching — the module registers its own en/de messages via i18n:registerModule
  i18n: {
    strategy: 'no_prefix',
  },
  // Configured directly via the mongocamp module's own config key.
  // Embedded server by default: the MongoCamp API runs inside this app's Nitro at /api/mongocamp-server,
  // on the MongoDB of CONNECTION_HOST/CONNECTION_PORT (default localhost:27017).
  // MONGOCAMP_EXTERNAL=true uses the server at MONGOCAMP_URL instead.
  mongocamp: {
    url: process.env.MONGOCAMP_EXTERNAL === 'true' ? process.env.MONGOCAMP_URL : '',
    server: {
      enabled: process.env.MONGOCAMP_EXTERNAL !== 'true',
      config: {
        CONNECTION_DATABASE: process.env.CONNECTION_DATABASE ?? 'nuxt-ui-mongocamp-playground',
        // server 3.0 (plan 39): every auth flow on — the mails go to the console (server/plugins/playground-auth-mail.ts)
        AUTH_SESSIONS: true,
        AUTH_REGISTRATION: 'open',
        AUTH_PASSWORD_RESET: true,
        AUTH_PASSWORDLESS: true,
        AUTH_APP_URL: 'http://localhost:3000',
        // the demo webhook receiver is this app (server/api/playground/webhook.post.ts)
        WEBHOOKS_ALLOW_PRIVATE: true,
      },
    },
    // Optional — only needed to demo server proxy auth mode (MONGOCAMP_USE_SERVER_PROXY=true
    // below). Stored server-side only, never sent to the browser.
    apiKey: process.env.MONGOCAMP_API_KEY,
    paginationSize: 1000,
    tokenRefreshInterval: 60 * 1000,
    refreshToken: true,
  },
  nuxtUiMongocamp: {
    // Proxy mode has no login, so the route guards could never unlock (docs/guide/server-proxy-auth.md) — off there
    useGlobalAuthMiddleware: process.env.MONGOCAMP_USE_SERVER_PROXY !== 'true',
    notAllowedPath: '/',
    managerRoles: ['manager'],
    securedRouteParts: ['/secured/**'],
    managementRouteParts: ['/secured/manager/**'],
    adminRouteParts: ['/secured/admin/**'],
    // Collections and buckets outside the admin area: every signed-in user browses what their grants allow (the server
    // lists only readable collections and answers 403 for the rest); the admin-only actions stay hidden for them
    paths: {
      collections: '/secured/collections',
      buckets: '/secured/buckets',
    },
    // Session guard plus offline mode: an expired token is cleared only while the server can be reached
    // (docs/guide/session-handling.md#offline-apps)
    sessionGuard: process.env.MONGOCAMP_USE_SERVER_PROXY !== 'true',
    offline: true,
    // Opt-in demo of server proxy auth mode — see docs/guide/server-proxy-auth.md and
    // server/plugins/mongocamp-proxy-guard.ts. Off by default so the playground's normal
    // login-based workflow above is unaffected.
    useServerProxy: process.env.MONGOCAMP_USE_SERVER_PROXY === 'true',
  },
})
