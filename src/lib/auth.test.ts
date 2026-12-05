import { describe, expect, it } from 'vitest'
import { createAuth } from './auth'

const SECRET = 'test-secret-for-auth-unit-tests-32-chars!!'

describe('createAuth', () => {
  it('throws when secret is missing', () => {
    expect(() => createAuth({})).toThrowError(/BETTER_AUTH_SECRET/)
  })

  it('throws on placeholder secret', () => {
    expect(() => createAuth({ BETTER_AUTH_SECRET: 'replace-with-openssl-rand-base64-32' })).toThrowError(
      /BETTER_AUTH_SECRET/,
    )
  })

  it('throws on the old hardcoded test secret', () => {
    expect(() =>
      createAuth({ BETTER_AUTH_SECRET: 'test-secret-for-local-dev-only-32-chars!!' }),
    ).toThrowError(/BETTER_AUTH_SECRET/)
  })

  it('builds auth instance with a real secret', () => {
    const auth = createAuth({
      BETTER_AUTH_SECRET: SECRET,
      GITHUB_CLIENT_ID: 'dummy',
      GITHUB_CLIENT_SECRET: 'dummy',
      DISCORD_CLIENT_ID: 'dummy',
      DISCORD_CLIENT_SECRET: 'dummy',
    })
    expect(auth.handler).toBeDefined()
    expect(auth.api).toBeDefined()
  })
})
