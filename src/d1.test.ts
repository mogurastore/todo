import { beforeAll, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import app from './index'
import { createTestSession } from './test/session'

const SECRET = 'test-secret-for-d1-tests-32-chars!!'
let cookie: string

const testEnv = () => ({ DB: env.DB, BETTER_AUTH_SECRET: SECRET })

beforeAll(async () => {
  cookie = await createTestSession(env.DB, SECRET, {
    name: 'D1 User',
    image: 'https://example.com/avatar.png',
  })
})

describe('with D1', () => {
  it('shows dashboard when authenticated', async () => {
    const res = await app.request('/', { headers: { cookie } }, testEnv())
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toContain('D1 User')
    expect(text).toContain('https://example.com/avatar.png')
  })

  it('redirects authenticated /login to /', async () => {
    const res = await app.request('/login', { headers: { cookie } }, testEnv())
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/')
  })

  it('redirects unauthenticated / to /login', async () => {
    const res = await app.request('/', {}, testEnv())
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/login')
  })
})
