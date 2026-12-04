import MyModule from '../../../src/module'

// Boots the embedded MongoCamp server (inside this app's Nitro at /api/mongocamp-server) on a real MongoDB:
// CONNECTION_HOST/CONNECTION_PORT (default localhost:27017), database CONNECTION_DATABASE (default nuxt-ui-mongocamp-test).
// CI provides the MongoDB as a service container; test/embedded.test.ts skips locally when none answers.
export default defineNuxtConfig({
  modules: [
    MyModule,
  ],
  runtimeConfig: {
    testAdmin: { userId: 'e2e-admin', password: 'e2e-admin-password' },
  },
  mongocamp: {
    url: '',
    server: {
      enabled: true,
      jobs: false,
      config: {
        CONNECTION_DATABASE: process.env.CONNECTION_DATABASE ?? 'nuxt-ui-mongocamp-test',
        // server 3.0 (plan 39): the opt-in auth flows, webhooks to the fixture's own receiver
        AUTH_SESSIONS: true,
        AUTH_REGISTRATION: 'open',
        AUTH_PASSWORDLESS: true,
        AUTH_PASSWORD_RESET: true,
        // short, so the contract test reaches the reuse detection (4014) without waiting long
        AUTH_REFRESH_GRACE_DURATION: '1s',
        AUTH_APP_URL: 'http://app.test',
        WEBHOOKS_ALLOW_PRIVATE: true,
      },
    },
    refreshToken: false,
  },
})
