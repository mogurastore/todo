import { describe, expect, it } from 'vitest'
import app from './index'

describe('GET /', () => {
  it('returns 200 with Hello', async () => {
    const res = await app.request('/')
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toContain('Hello!')
  })
})
