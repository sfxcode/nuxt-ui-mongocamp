import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import type { DOMWrapper } from '@vue/test-utils'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { UApp } from '#components'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import MongocampRegister from '../../src/runtime/components/MongocampRegister.vue'

enableAutoUnmount(afterEach)

const { auth, state } = vi.hoisted(() => ({ auth: { register: vi.fn() }, state: { proxy: false } }))
mockNuxtImport('useMongocampAuth', () => () => auth)
mockNuxtImport('useMongocampProxyMode', () => () => state.proxy)

const TOKEN = 'invite-token-1234567890'
const wait = (ms = 50) => new Promise(resolve => setTimeout(resolve, ms))
const mount = (route = '/', props: Record<string, unknown> = {}) =>
  mountSuspended(defineComponent({ setup: () => () => h(UApp, () => h(MongocampRegister, props)) }), { route })

function input(scope: { findAll: DOMWrapper<Element>['findAll'], find: DOMWrapper<Element>['find'] }, label: string) {
  const id = scope.findAll('label').find(l => l.text().replace(/\s*\*$/, '') === label)?.attributes('for')
  if (!id) throw new Error(`no label ${label}`)
  return scope.find(`#${id}`)
}

async function fill(component: Awaited<ReturnType<typeof mount>>, password = 'long-enough-1', confirm = password) {
  await input(component, 'E-mail address').setValue('new@example.org')
  await input(component, 'Display name').setValue(' New ')
  await input(component, 'Password').setValue(password)
  await input(component, 'Repeat the password').setValue(confirm)
  await wait(200)
  // happy-dom: a click does not submit a non-modal form (see MongocampLogin.test.ts)
  await component.find('form').trigger('submit')
  await flushPromises()
  await wait()
}

const failure = (status: number, body: unknown = {}) => Object.assign(new Error('Response returned an error code'), { response: new Response(JSON.stringify(body), { status }) })

beforeEach(() => {
  vi.clearAllMocks()
  state.proxy = false
  auth.register.mockResolvedValue(undefined)
})

describe('MongocampRegister', () => {
  it('registers with address, display name and password and says a mail is on its way', async () => {
    const component = await mount()
    expect(component.text()).toContain('Create an account')
    await fill(component)
    expect(auth.register).toHaveBeenCalledWith({ email: 'new@example.org', password: 'long-enough-1', displayName: 'New' })
    expect(component.find('[data-test="register-done"]').text()).toContain('If new@example.org can be registered')
  })

  it('checks the password length and the repetition before sending', async () => {
    const component = await mount()
    await fill(component, 'short')
    await fill(component, 'long-enough-1', 'long-enough-2')
    expect(auth.register).not.toHaveBeenCalled()
  })

  it('takes the invitation from ?token= and says the account is ready', async () => {
    const component = await mount(`/?token=${TOKEN}`)
    expect(component.text()).toContain('Accept the invitation')
    await fill(component)
    expect(auth.register).toHaveBeenCalledWith(expect.objectContaining({ inviteToken: TOKEN }))
    expect(component.find('[data-test="register-done"]').text()).toContain('Your account is ready')
  })

  it('an invalid invitation (4403) and registration switched off (404) say so', async () => {
    auth.register.mockRejectedValueOnce(failure(400, { code: 4403, msg: 'invalid token' }))
    const invited = await mount(`/?token=${TOKEN}`)
    await fill(invited)
    expect(invited.find('[role="alert"]').text()).toContain('This invitation is no longer valid')

    auth.register.mockRejectedValueOnce(failure(404))
    const closed = await mount()
    await fill(closed)
    expect(closed.find('[role="alert"]').text()).toBe('Registration is not open on this server.')
  })

  it('proxy mode: a note instead of the form', async () => {
    state.proxy = true
    const component = await mount()
    expect(component.text()).toContain('Not available in server proxy mode')
    expect(component.find('form').exists()).toBe(false)
  })
})
