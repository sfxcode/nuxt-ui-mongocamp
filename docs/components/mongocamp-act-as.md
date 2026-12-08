# MongocampActAs

"Write as another user" for administrators (server 2.8, `X-AUTH-ACT-AS`). Pick a user and every write this app sends is
attributed to them: `createdBy`/`owner` become that user, and the audit record names the user and, as `actedBy`, the
administrator ([history](/components/mongocamp-document-history) shows "by administrator …").

```vue
<MongocampActAs />
```

No props. It renders nothing unless the signed-in user is known to be an administrator, and never in
[server proxy mode](/guide/server-proxy-auth) (the proxy would have to forward and authorise the header itself).
[`MongocampCollectionData`](/components/mongocamp-collection-data) shows it for writers.

**The permissions stay the administrator's.** Acting as a user without a grant on a collection still writes; this is
attribution, not impersonation — it cannot be used to test what a user may do (the picker says so). While a user is chosen
a warning badge **Writing as …** and **Stop** are shown; the choice is never stored — it ends with **Stop**, when the table
it was made on goes away, a reload, a logout, or another signed-in user. The user list is asked on first open.

Only writes carry the header (reads ignore it); an unknown user is refused by the server with a `401` that the module turns
into a `422` with the server's own message, so the administrator is not logged out. Data and rules:
[`useMongocampActAs`](/composables/use-mongocamp-act-as).

Root class `mongocamp-act-as`; part `toolbar`.
