#!/usr/bin/env node
// Fills the playground's declared collections `customers`, `orders` and `notes` with sample data — through the server's API, so the
// declared behaviours apply (timestamps, owner, version, audit). Only an empty collection is filled; run it again after a drop.
//
//   pnpm run dev                          # the playground on localhost:3000
//   node scripts/playground-seed.mjs
//
// Logs in like scripts/mongocamp-probe.mjs (MONGOCAMP_ADMIN_USER / MONGOCAMP_ADMIN_PASSWORD from playground/.env), then
// creates/updates the demo accounts demo-manager and demo-reader (passwords MONGOCAMP_DEMO_*_PASSWORD, see the end).
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const env = { ...process.env }
try {
  for (const line of readFileSync(join(root, 'playground/.env'), 'utf8').split('\n')) {
    const i = line.indexOf('=')
    if (i > 0 && !line.startsWith('#')) env[line.slice(0, i).trim()] ??= line.slice(i + 1).trim().replace(/^["']|["']$/g, '')
  }
}
catch {
  // no playground/.env: the environment must hold the values
}

const base = env.MONGOCAMP_PROBE_URL || 'http://localhost:3000/api/mongocamp-server'
const headers = { 'content-type': 'application/json' }
const login = await fetch(`${base}/auth/login`, { method: 'POST', headers, body: JSON.stringify({ userId: env.MONGOCAMP_ADMIN_USER, password: env.MONGOCAMP_ADMIN_PASSWORD }) })
const token = (await login.json().catch(() => ({}))).authToken
if (!token) {
  console.error(`login failed (${login.status}) — is the playground running and playground/.env set?`)
  process.exit(1)
}
headers.authorization = `Bearer ${token}`

async function call(method, path, body) {
  const response = await fetch(`${base}/mongodb/collections/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await response.text()
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`)
  return text ? JSON.parse(text) : null
}

const count = async collection => (await call('POST', `${collection}/documents/count?withDeleted=true`, { filter: '' })).count

const CUSTOMERS = [
  { name: 'Ada Lovelace', email: 'ada@example.com', city: 'London' },
  { name: 'Grace Hopper', email: 'grace@example.com', city: 'New York' },
  { name: 'Alan Turing', email: 'alan@example.com', city: 'Manchester' },
  { name: 'Katherine Johnson', email: 'katherine@example.com', city: 'Hampton' },
  { name: 'Konrad Zuse', email: 'konrad@example.com', city: 'Berlin' },
  { name: 'Barbara Liskov', city: 'Boston' },
]
const STATUSES = ['open', 'paid', 'shipped', 'delivered', 'cancelled']
const ITEMS = ['Keyboard', 'Monitor', 'Mouse', 'Laptop stand', 'USB hub', 'Headset', 'Webcam', 'Desk lamp']

let customerIds
if (await count('customers') === 0) {
  customerIds = (await call('PUT', 'customers/documents/many/insert', CUSTOMERS)).insertedIds
  console.log(`customers: inserted ${customerIds.length}`)
}
else {
  const rows = await call('POST', 'customers/documents/search?rowsPerPage=100', { filter: '' })
  customerIds = rows.map(row => row._id?.$oid ?? row._id)
  console.log(`customers: kept ${customerIds.length} (not empty)`)
}

if (await count('orders') === 0) {
  const orders = Array.from({ length: 40 }, (_, i) => {
    const quantity = 1 + (i * 7) % 4
    const price = 19 + (i * 37) % 180
    return {
      name: `${ITEMS[i % ITEMS.length]} order`,
      number: 1001 + i,
      status: STATUSES[(i * 3) % STATUSES.length],
      customerId: { $oid: customerIds[i % customerIds.length] },
      quantity,
      total: quantity * price + 0.5,
      notes: i % 5 === 0 ? 'express delivery' : undefined,
    }
  })
  const { insertedIds } = await call('PUT', 'orders/documents/many/insert', orders)
  console.log(`orders: inserted ${insertedIds.length}`)
  // one order with a dangling customer reference (the cell shows "not readable")
  await call('PUT', 'orders/documents', { name: 'Orphaned order', number: 1999, status: 'open', customerId: { $oid: '000000000000000000000000' }, quantity: 1, total: 9.99 })
  console.log('orders: inserted 1 with a missing customer')
}
else {
  console.log('orders: kept (not empty)')
}

const NOTES = [
  { name: 'Release checklist', text: 'Bump the version, update the changelog, tag the release.', tags: ['release'] },
  { name: 'Meeting notes', text: 'Discussed the declared collections and the reference cells.', tags: ['meeting'] },
  { name: 'Ideas', text: 'Reverse lookups: the orders of one customer.', tags: ['ideas', 'ui'] },
  { name: 'Shopping list', text: 'Coffee, milk, bread.', tags: [] },
  { name: 'Bug report', text: 'The export button does nothing on page 2.', tags: ['bug'] },
]
if (await count('notes') === 0) {
  console.log(`notes: inserted ${(await call('PUT', 'notes/documents/many/insert', NOTES)).insertedIds.length}`)
}
else {
  console.log('notes: kept (not empty)')
}

// Demo accounts for checking the non-admin views (plan 34): a manager — `manager` is the playground's manager role
// (nuxt.config.ts `managerRoles`) — and a standard user `demo-reader`: notes read-only, orders read/write without
// administrate (no "Show deleted"), nothing on customers (the reference picker of an order falls back to the id input),
// and read on the bucket test_images — a BUCKET grant: server 2.6 opens a bucket's files only with bucket grants. Server 2.11:
// articles (drafts) for both — the manager edits and publishes, the reader sees published articles only; `articles` deletes are
// for the role `manager` (an access rule: a reader with a write grant would get 403 code 4033). Passwords from playground/.env; an unset one skips that account.
// Idempotent: present roles get their grants again, present users their roles and password.
async function admin(method, path, body) {
  const response = await fetch(`${base}/admin/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  if (response.status === 404 && method === 'GET') return null
  const text = await response.text()
  if (!response.ok) throw new Error(`${method} admin/${path}: ${response.status} ${text}`)
  return text ? JSON.parse(text) : null
}

const grant = (name, write, administrate = write) => ({ name, read: true, write, administrate, grantType: 'COLLECTION' })
const DEMO_ROLES = [
  { name: 'manager', collectionGrants: [...['customers', 'orders', 'notes', 'articles'].map(name => grant(name, true)), { name: 'avatars', read: true, write: true, administrate: false, grantType: 'BUCKET' }] },
  // server 2.11 (plan 38): articles read-only — published states only, no Drafts switch, no Publishing menu
  { name: 'demo-reader', collectionGrants: [grant('orders', true, false), grant('notes', false), grant('articles', false), { name: 'test_images', read: true, write: false, administrate: false, grantType: 'BUCKET' }] },
]
const DEMO_USERS = [
  // server 3.0 user fields (plan 39): display name and a (verified) address, set with PATCH /admin/users/{id}
  { userId: 'demo-manager', password: env.MONGOCAMP_DEMO_MANAGER_PASSWORD, roles: ['manager'], fields: { displayName: 'Demo Manager', email: 'demo-manager@example.org', emailVerified: true } },
  { userId: 'demo-reader', password: env.MONGOCAMP_DEMO_READER_PASSWORD, roles: ['demo-reader'], fields: { displayName: 'Demo Reader', email: 'demo-reader@example.org', emailVerified: true } },
].filter(user => user.password)

if (DEMO_USERS.length) {
  for (const role of DEMO_ROLES) {
    const body = { isAdmin: false, collectionGrants: role.collectionGrants }
    if (await admin('GET', `roles/${role.name}`)) await admin('PATCH', `roles/${role.name}`, body)
    else await admin('PUT', 'roles', { name: role.name, ...body })
  }
  for (const user of DEMO_USERS) {
    if (await admin('GET', `users/${user.userId}`)) {
      await admin('PATCH', `users/${user.userId}/roles`, user.roles)
      await admin('PATCH', `users/${user.userId}/password`, { password: user.password })
      console.log(`${user.userId}: updated (roles ${user.roles.join(', ')})`)
    }
    else {
      await admin('PUT', 'users', { userId: user.userId, password: user.password, roles: user.roles })
      console.log(`${user.userId}: created (roles ${user.roles.join(', ')})`)
    }
    await admin('PATCH', `users/${user.userId}`, user.fields)
  }
}
else {
  console.log('demo accounts: skipped (MONGOCAMP_DEMO_MANAGER_PASSWORD / MONGOCAMP_DEMO_READER_PASSWORD not set)')
}
