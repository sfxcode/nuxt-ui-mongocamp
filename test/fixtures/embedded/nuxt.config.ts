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
      config: { CONNECTION_DATABASE: process.env.CONNECTION_DATABASE ?? 'nuxt-ui-mongocamp-test' },
    },
    refreshToken: false,
  },
})
