# useMongocampActAs

"Write as another user" for administrators (server 2.8 `X-AUTH-ACT-AS`, findings in the module's server notes: the grants
stay the administrator's, the audit record carries `actedBy`). Session mode only.

```ts
const { target, active, available, set, clear } = useMongocampActAs()
set('ann') // every write now carries X-AUTH-ACT-AS: ann
clear()
```

| Member | Description |
|---|---|
| `available` | `true` when the signed-in user is known to be an administrator and the app is not in server proxy mode. |
| `target` | The user written as, or `''` — a choice made by another signed-in user counts as none. |
| `active` | `target !== ''`. |
| `set(userId)` | Starts writing as `userId`; returns `false` (and clears) for an empty name, the own user, or when not `available`. |
| `clear()` | Stops. |

The state lives in `useState` (never in storage). Every client from `useMongocampClientApi()` adds the header to
`POST`/`PUT`/`PATCH`/`DELETE` requests while a target is active — not to the auth endpoints — and turns the server's `401`
for an unknown user ("the user X does not exist", code 4011) into a `422` with the same body and drops the target; a dead
token is still a `401`. Component: [`MongocampActAs`](/components/mongocamp-act-as).
