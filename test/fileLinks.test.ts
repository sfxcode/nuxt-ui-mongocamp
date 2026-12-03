import { describe, expect, it } from 'vitest'
import { signedLinkUrl } from '../src/runtime/utils/fileLinks'

describe('signedLinkUrl (server 2.11)', () => {
  const url = '/files/signed/tok'
  it('puts the server address in front and resolves a relative one against the page', () => {
    expect(signedLinkUrl(url, '/api/mongocamp-server', 'http://localhost:3000')).toBe('http://localhost:3000/api/mongocamp-server/files/signed/tok')
    expect(signedLinkUrl(url, '/api/mongocamp-server/', 'http://localhost:3000')).toBe('http://localhost:3000/api/mongocamp-server/files/signed/tok')
    expect(signedLinkUrl(url, 'https://camp.example.com', 'http://localhost:3000')).toBe('https://camp.example.com/files/signed/tok')
    expect(signedLinkUrl('files/signed/tok', 'https://camp.example.com/', 'x')).toBe('https://camp.example.com/files/signed/tok')
    expect(signedLinkUrl(url, undefined, 'https://app.example.com')).toBe('https://app.example.com/files/signed/tok')
  })

  it('keeps an absolute url', () => {
    expect(signedLinkUrl('https://cdn.example.com/files/signed/tok', '/api', 'http://localhost')).toBe('https://cdn.example.com/files/signed/tok')
  })
})
