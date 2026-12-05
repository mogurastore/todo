import { describe, expect, it } from 'vitest'
import app from './index'

describe('GET /', () => {
  it('redirects to login when unauthenticated', async () => {
    const res = await app.request('/')
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/login')
  })
})

describe('GET /login', () => {
  it('shows GitHub and Discord login buttons', async () => {
    const res = await app.request('/login')
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toContain('GitHub')
    expect(text).toContain('Discord')
    expect(text).toContain('data-sign-in="github"')
    expect(text).toContain('data-sign-in="discord"')
    expect(text).toContain('client.ts')
  })
})

describe('better-auth handler', () => {
  const testEnv = { BETTER_AUTH_SECRET: 'test-secret-for-auth-handler-tests-32-chars!!' }

  it('returns null session when unauthenticated', async () => {
    const res = await app.request('/api/auth/get-session', {}, testEnv)
    expect(res.status).toBe(200)
    expect(await res.json()).toBeNull()
  })

  it('fails fast when secret is missing', async () => {
    const res = await app.request('/api/auth/get-session')
    expect(res.status).toBe(500)
  })

  it('starts GitHub sign-in via JSON endpoint', async () => {
    const res = await app.request(
      '/api/auth/sign-in/social',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'github', callbackURL: '/' }),
      },
      testEnv,
    )
    expect(res.status).toBe(200)
    const body = await res.text()
    expect(body).toContain('github.com')
  })

  it('starts Discord sign-in via JSON endpoint', async () => {
    const res = await app.request(
      '/api/auth/sign-in/social',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: 'discord', callbackURL: '/' }),
      },
      testEnv,
    )
    expect(res.status).toBe(200)
    const body = await res.text()
    expect(body).toContain('discord.com')
  })
})
