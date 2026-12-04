import { defineHandler } from 'nitro'

export default defineHandler(() => (globalThis as unknown as { __e2eHooks?: unknown[] }).__e2eHooks ?? [])
