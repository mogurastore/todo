import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import { drizzle } from 'drizzle-orm/d1'
import { eq } from 'drizzle-orm'
import * as schema from '../auth-schema'
import app from './index'
import { TEST_SECRET } from './test/env'
import { createTestSession } from './test/session'
import { ensureDefaultList } from './lib/lists'

async function createUserSession(name: string) {
  const email = `${name.replace(/[^a-zA-Z0-9]/g, '')}-${crypto.randomUUID()}@example.com`
  const cookie = await createTestSession(env.DB, TEST_SECRET, { name, email })
  return { cookie, email }
}

describe('Seam A: menu shows list links', () => {
  it('shows default and second list links on /, /all and /plan', async () => {
    const { cookie, email } = await createUserSession('Menu Lists User')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    const def = await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'second-list', isDefault: false, position: 'a1' })
      .returning()

    for (const path of ['/', '/all', '/plan'] as const) {
      const res = await app.request(path, { headers: { cookie } })
      expect(res.status).toBe(200)
      const text = await res.text()
      const detailsStart = text.indexOf('<details')
      const detailsEnd = text.indexOf('</details>')
      expect(detailsStart).toBeGreaterThanOrEqual(0)
      const menuHtml = text.slice(detailsStart, detailsEnd)
      expect(menuHtml).toContain(`href="/lists/${def.id}"`)
      expect(menuHtml).toContain(def.name)
      expect(menuHtml).toContain(`href="/lists/${second.id}"`)
      expect(menuHtml).toContain('second-list')
    }
  })
})
