// Server 3.0 user fields (`email`, `emailVerified`, `displayName`, `disabled`, `lastLoginAt`) — what the users table
// shows and what an edit sends with `PATCH /admin/users/{id}`.
import type { UserProfile, UserUpdateRequest } from '@sfxcode/nuxt-mongocamp-server'

export interface UserFieldsForm {
  displayName: string
  email: string
  emailVerified: boolean
}

export function userFieldsForm(user: Pick<UserProfile, 'displayName' | 'email' | 'emailVerified'>): UserFieldsForm {
  return { displayName: user.displayName ?? '', email: user.email ?? '', emailVerified: user.emailVerified === true }
}

/**
 * The changes of an edit, nothing for an unchanged field: a cleared text is `null` (removes the field on the server),
 * text is trimmed. `emailVerified` is only sent when it changed and there is an address.
 */
export function userFieldChanges(original: UserFieldsForm, form: UserFieldsForm): UserUpdateRequest {
  const changes: UserUpdateRequest = {}
  for (const key of ['displayName', 'email'] as const) {
    const before = original[key].trim()
    const after = (form[key] ?? '').trim()
    if (after !== before) changes[key] = after === '' ? null : after
  }
  const hasEmail = (changes.email === undefined ? original.email.trim() : changes.email ?? '') !== ''
  if (hasEmail && Boolean(form.emailVerified) !== original.emailVerified) changes.emailVerified = Boolean(form.emailVerified)
  return changes
}

export type UserState = 'disabled' | 'unverified'

/** Badges of a row: disabled first; an address that is not verified (no address ⇒ nothing to verify). */
export function userStates(user: Pick<UserProfile, 'disabled' | 'email' | 'emailVerified'>): UserState[] {
  const states: UserState[] = []
  if (user.disabled === true) states.push('disabled')
  if (user.email && user.emailVerified !== true) states.push('unverified')
  return states
}

/** `lastLoginAt` as a time value for sorting (`0` = never); the generated client gives a `Date`, a raw answer a string. */
export function lastLoginTime(value: Date | string | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0
  const time = (value instanceof Date ? value : new Date(value)).getTime()
  return Number.isNaN(time) ? 0 : time
}
