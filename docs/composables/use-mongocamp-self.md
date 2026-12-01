# useMongocampSelf

Who "I" am, for UI decisions such as protecting one's own row — in both auth modes.

```ts
const { userId, status, load } = useMongocampSelf()
await load()
const isSelf = (user: string) => userId.value !== '' && user === userId.value
```

| Return | Description |
|---|---|
| `userId` | `ComputedRef<string>` — session mode: the signed-in user (`''` after a logout); [server proxy mode](/guide/server-proxy-auth): the user that owns the server's api key. `''` while unknown |
| `status` | `'idle' \| 'loading' \| 'ready' \| 'failed'` — always `'ready'` in session mode |
| `load()` | Proxy mode: `GET /auth/profile` through the proxy, **once per app** (the key does not change while the app runs); callers asking together share one request. Session mode: no request. Never throws; 15 s timeout |

Used by [`MongocampUsers`](/components/mongocamp-users): the api key's own row cannot be deleted and gets no new api key in
proxy mode — either would cut off the proxy.
