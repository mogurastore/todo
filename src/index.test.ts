import { describe, expect, it } from 'vitest'
import app from './index'

describe('GET /', () => {
  it('redirects to login when unauthenticated', async () => {
    const res = await app.request('/')
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/login')
  })
})
