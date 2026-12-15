import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import { drizzle } from 'drizzle-orm/d1'
import { eq } from 'drizzle-orm'
import * as schema from '../auth-schema'
import app from './index'
import { TEST_SECRET } from './test/env'
import { createTestSession } from './test/session'
import { ensureDefaultList } from './lib/lists'
import { createTodo } from './lib/todos'

function formBody(params: Record<string, string>) {
  return new URLSearchParams(params).toString()
}

async function createUserSession(name: string) {
  const email = `${name.replace(/[^a-zA-Z0-9]/g, '')}-${crypto.randomUUID()}@example.com`
  const cookie = await createTestSession(env.DB, TEST_SECRET, { name, email })
  return { cookie, email }
}

describe('Seam B: GET /lists/:id filters', () => {
  it('shows only that list todos and menu with returnTo', async () => {
    const { cookie, email } = await createUserSession('List Detail User')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    const def = await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'second-detail', isDefault: false, position: 'a1' })
      .returning()
    const defTitle = `def todo ${crypto.randomUUID()}`
    const secondTitle = `second todo ${crypto.randomUUID()}`
    await createTodo(env.DB, def.id, defTitle)
    await createTodo(env.DB, second.id, secondTitle)

    const res = await app.request(`/lists/${second.id}`, { headers: { cookie } })
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toContain(secondTitle)
    expect(text).not.toContain(defTitle)
    expect(text).toContain(`name="returnTo" value="/lists/${second.id}"`)
    expect(text).toContain(`href="/lists/${def.id}"`)
    expect(text).toContain(`href="/lists/${second.id}"`)
  })

  it('creates a todo in that list from POST /todos', async () => {
    const { cookie, email } = await createUserSession('List Create User')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    const def = await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'second-create', isDefault: false, position: 'a1' })
      .returning()
    const title = `created in second ${crypto.randomUUID()}`
    const created = await app.request('/todos', {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title, returnTo: `/lists/${second.id}` }),
    })
    expect(created.status).toBe(302)
    expect(created.headers.get('location')).toBe(`/lists/${second.id}`)

    const secondPage = await app.request(`/lists/${second.id}`, { headers: { cookie } })
    expect(await secondPage.text()).toContain(title)

    const defPage = await app.request(`/lists/${def.id}`, { headers: { cookie } })
    expect(await defPage.text()).not.toContain(title)
  })
})

describe('Seam C: GET /lists/:id 404', () => {
  it('returns 404 for unknown and other users list', async () => {
    const alice = await createUserSession('List Alice 404')
    const bob = await createUserSession('List Bob 404')
    const orm = drizzle(env.DB, { schema })
    const [aliceUser] = await orm.select().from(schema.user).where(eq(schema.user.email, alice.email)).limit(1)
    const aliceDef = await ensureDefaultList(env.DB, aliceUser.id)

    const unknown = await app.request('/lists/999999999', { headers: { cookie: alice.cookie } })
    expect(unknown.status).toBe(404)

    const other = await app.request(`/lists/${aliceDef.id}`, { headers: { cookie: bob.cookie } })
    expect(other.status).toBe(404)
  })
})
