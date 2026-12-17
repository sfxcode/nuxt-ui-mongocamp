# Authentication flows (server 3.0)

MongoCamp server 3.0 adds opt-in auth flows: registration, invitations, e-mail verification, password reset, login by
link or code, and sessions with rotating refresh tokens. Each is a server setting; the server announces only sessions
(capabilities feature `authSessions`), so the module's pages and actions are opt-in too — put a page on its path, set a
prop.

| Server setting | Module piece | Path |
|---|---|---|
| `AUTH_REGISTRATION=open` | [`MongocampRegister`](/components/mongocamp-register) | `paths.register` (`/register`) |
| `AUTH_REGISTRATION=invite` | **Invite User** of [`MongocampUsers`](/components/mongocamp-users) (`invite` prop) + `MongocampRegister` | `/register?token=` |
| (verification mails of an open registration) | [`MongocampVerifyEmail`](/components/mongocamp-verify-email) | `paths.verifyEmail` (`/verify-email`) |
| `AUTH_PASSWORD_RESET=true` | [`MongocampResetPassword`](/components/mongocamp-reset-password) + `forgot-password` of [`MongocampLogin`](/components/mongocamp-login) | `paths.resetPassword` (`/reset-password`) |
| `AUTH_PASSWORDLESS=true` | `passwordless` of [`MongocampLogin`](/components/mongocamp-login) + [`MongocampLoginLink`](/components/mongocamp-login-link) | `paths.loginLink` (`/login-link`) |
| `AUTH_SESSIONS=true` | **Sessions** card of [`MongocampAccount`](/components/mongocamp-account) | — |

`open` and `invite` exclude each other. `AUTH_REQUIRE_VERIFIED_EMAIL=true` refuses the login of an unverified address
(`403`, code `4035` — [`MongocampLogin`](/components/mongocamp-login) says so). `AUTH_PASSWORD_MIN_LENGTH` (default 8) is
the `minPasswordLength` prop of the pages.

## The pages are public

The server mails links to `AUTH_APP_URL` + the path (`/register?token=…`, `/verify-email?token=…`). Create a page for
each flow you switch on, outside the [protected routes](/guide/route-protection):

```vue
<!-- pages/verify-email.vue -->
<template>
  <MongocampVerifyEmail />
</template>
```

If your pages live elsewhere, set both: the module option `paths` and a server `AUTH_APP_URL` whose links reach them.

::: warning `AUTH_APP_URL` is required (server 3.4)
Since server 3.4 the mailed links are built **only** from `AUTH_APP_URL` — a request's `Host` header is never used any more. Without it the auth flows that send a link (registration, verification, reset, passwordless, invitation) are refused. Set it to the public address of your app (`https://app.example.org`, no trailing path). The attempts at a 6-digit code are reserved atomically, so parallel guesses cannot exceed the limit.
:::

## Sending the mails

The server sends no mail. Every mail is a Nitro hook `mongocamp:auth:mail` with `{ kind: 'verify' | 'reset' | 'invite' |
'magic', to, url, token, code?, expiresAt, user? }` — the app sends it (at most one mail of a kind per address and minute):

```ts
// server/plugins/auth-mail.ts
import { definePlugin } from 'nitro'

export default definePlugin((nitroApp) => {
  nitroApp.hooks.hook('mongocamp:auth:mail', async (mail) => {
    await sendMail({ to: mail.to, subject: mail.kind, text: `${mail.url}${mail.code ? `\n\nCode: ${mail.code}` : ''}` })
  })
})
```

The hook is not awaited by the request, so a slow mail server does not slow the answer. The playground prints the mails
to the console of the dev server instead (`playground/server/plugins/playground-auth-mail.ts`).

## No account enumeration

Registration, a new verification link and a password reset answer `202` whether or not the address exists, and the
pages say *if the address …, a mail is on its way*. A used, expired or unknown token is `400`, code `4403`.
