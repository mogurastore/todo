import { beforeAll, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import app from '../index'
import { TEST_SECRET } from '../test/env'
import { createTestSession } from '../test/session'
import { getDashboard } from '../test/request'
describe('GET /login HTML title', () => {
  it('login page has TodoMogura title', async () => {
    const res = await app.request('/login')
    expect(res.status).toBe(200)
    expect(await res.text()).toContain('<title>TodoMogura</title>')
  })

  describe('with D1 session', () => {
    let cookie: string

    beforeAll(async () => {
      cookie = await createTestSession(env.DB, TEST_SECRET, {
        name: 'Title User',
      })
    })

    it('dashboard has TodoMogura title', async () => {
      expect(await getDashboard(cookie)).toContain('<title>TodoMogura</title>')
    })
  })
})
