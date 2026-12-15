import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import { drizzle } from 'drizzle-orm/d1'
import { eq } from 'drizzle-orm'
import * as schema from '../auth-schema'
import app from './index'
import {
  archiveListForUser,
  ensureDefaultList,
  listArchivedListsForUser,
  listListsForUser,
  unarchiveListForUser,
} from './lib/lists'
import { TEST_SECRET } from './test/env'
import { createTestSession } from './test/session'

async function createUserSession(name: string) {
  const email = `${name.replace(/[^a-zA-Z0-9]/g, '')}-${crypto.randomUUID()}@example.com`
  const cookie = await createTestSession(env.DB, TEST_SECRET, { name, email })
  return { cookie, email }
}

describe('Seam A: unarchiveListForUser', () => {
  it('unarchives keeping position and returning to normal lists', async () => {
    const orm = drizzle(env.DB, { schema })
    const { email } = await createUserSession('Unarchive Lib')
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'to-unarchive', isDefault: false, position: 'a1' })
      .returning()
    await archiveListForUser(env.DB, second.id, user.id)

    const unarchived = await unarchiveListForUser(env.DB, second.id, user.id)
    expect(unarchived?.isArchived).toBe(false)
    expect(unarchived?.position).toBe('a1')

    const normal = await listListsForUser(env.DB, user.id)
    expect(normal.map((l) => l.id)).toContain(second.id)
    const archivedLists = await listArchivedListsForUser(env.DB, user.id)
    expect(archivedLists.map((l) => l.id)).not.toContain(second.id)
  })

  it('refuses default and unknown or other users list', async () => {
    const alice = await createUserSession('Unarchive Lib Alice')
    const bob = await createUserSession('Unarchive Lib Bob')
    const orm = drizzle(env.DB, { schema })
    const [aliceUser] = await orm.select().from(schema.user).where(eq(schema.user.email, alice.email)).limit(1)
    const [bobUser] = await orm.select().from(schema.user).where(eq(schema.user.email, bob.email)).limit(1)
    const aliceDef = await ensureDefaultList(env.DB, aliceUser.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: aliceUser.id, name: 'alice unarchive', isDefault: false, position: 'a1' })
      .returning()
    expect(await unarchiveListForUser(env.DB, second.id, aliceUser.id)).toBeNull()
    expect(await unarchiveListForUser(env.DB, aliceDef.id, aliceUser.id)).toBeNull()
    expect(await unarchiveListForUser(env.DB, 999999999, aliceUser.id)).toBeNull()
    await archiveListForUser(env.DB, second.id, aliceUser.id)
    expect(await unarchiveListForUser(env.DB, second.id, bobUser.id)).toBeNull()
  })

  it('restores the original ordering', async () => {
    const orm = drizzle(env.DB, { schema })
    const { email } = await createUserSession('Unarchive Order')
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [b] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'b-list', isDefault: false, position: 'a1' })
      .returning()
    const [c] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'c-list', isDefault: false, position: 'a2' })
      .returning()
    await archiveListForUser(env.DB, b.id, user.id)
    await unarchiveListForUser(env.DB, b.id, user.id)
    const normal = await listListsForUser(env.DB, user.id)
    expect(normal.map((l) => l.id).indexOf(b.id)).toBeLessThan(normal.map((l) => l.id).indexOf(c.id))
  })
})

describe('Seam B: archived todos exclusion', () => {
  it('excludes archived todos from /all and /', async () => {
    const { cookie, email } = await createUserSession('Unarchive Exclude All')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    const def = await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'excluded-list', isDefault: false, position: 'a1' })
      .returning()
    const hiddenTitle = `hidden todo ${crypto.randomUUID()}`
    const visibleTitle = `visible todo ${crypto.randomUUID()}`
    const { createTodo } = await import('./lib/todos')
    await createTodo(env.DB, second.id, hiddenTitle)
    await createTodo(env.DB, def.id, visibleTitle)
    await archiveListForUser(env.DB, second.id, user.id)

    const allText = await (await app.request('/all', { headers: { cookie } })).text()
    expect(allText).toContain(visibleTitle)
    expect(allText).not.toContain(hiddenTitle)

    const todayText = await (await app.request('/', { headers: { cookie } })).text()
    expect(todayText).not.toContain(hiddenTitle)
  })

  it('excludes archived todos from /plan', async () => {
    const { cookie, email } = await createUserSession('Unarchive Exclude Plan')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'excluded-plan-list', isDefault: false, position: 'a1' })
      .returning()
    const hiddenTitle = `hidden plan ${crypto.randomUUID()}`
    const { createTodo } = await import('./lib/todos')
    await createTodo(env.DB, second.id, hiddenTitle)
    await archiveListForUser(env.DB, second.id, user.id)

    const planText = await (await app.request('/plan', { headers: { cookie } })).text()
    expect(planText).not.toContain(hiddenTitle)
  })
})

describe('Seam B: POST /lists/:id/unarchive', () => {
  it('unarchives and redirects to the list', async () => {
    const { cookie, email } = await createUserSession('Unarchive Http')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'unarchive-http', isDefault: false, position: 'a1' })
      .returning()
    await archiveListForUser(env.DB, second.id, user.id)
    const res = await app.request(`/lists/${second.id}/unarchive`, {
      method: 'POST',
      headers: { cookie },
    })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(`/lists/${second.id}`)

    const [row] = await orm.select().from(schema.list).where(eq(schema.list.id, second.id)).limit(1)
    expect(row.isArchived).toBe(false)
  })

  it('refuses unknown or other users list', async () => {
    const alice = await createUserSession('Unarchive Http Alice')
    const bob = await createUserSession('Unarchive Http Bob')
    const orm = drizzle(env.DB, { schema })
    const [aliceUser] = await orm.select().from(schema.user).where(eq(schema.user.email, alice.email)).limit(1)
    await ensureDefaultList(env.DB, aliceUser.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: aliceUser.id, name: 'alice-unarchive-http', isDefault: false, position: 'a1' })
      .returning()
    await archiveListForUser(env.DB, second.id, aliceUser.id)

    const unknown = await app.request('/lists/999999999/unarchive', {
      method: 'POST',
      headers: { cookie: alice.cookie },
    })
    expect(unknown.status).toBe(404)

    const other = await app.request(`/lists/${second.id}/unarchive`, {
      method: 'POST',
      headers: { cookie: bob.cookie },
    })
    expect(other.status).toBe(404)
  })

  it('refuses default list', async () => {
    const { cookie, email } = await createUserSession('Unarchive Http Default')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    const def = await ensureDefaultList(env.DB, user.id)
    const res = await app.request(`/lists/${def.id}/unarchive`, {
      method: 'POST',
      headers: { cookie },
    })
    expect(res.status).toBe(400)
  })
})

describe('Seam C: unarchive UI', () => {
  it('shows unarchive dialog on archived list detail', async () => {
    const { cookie, email } = await createUserSession('Unarchive UI Detail')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'ui-unarchive-detail', isDefault: false, position: 'a1' })
      .returning()
    await archiveListForUser(env.DB, second.id, user.id)

    const page = await app.request(`/lists/${second.id}`, { headers: { cookie } })
    const text = await page.text()
    expect(text).toContain('アーカイブ解除')
    expect(text).toContain('list-unarchive-dialog')
    expect(text).toContain(`/lists/${second.id}/unarchive`)
  })

  it('shows archived list in normal menu after unarchive', async () => {
    const { cookie, email } = await createUserSession('Unarchive UI Menu')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'ui-unarchive-menu', isDefault: false, position: 'a1' })
      .returning()
    await archiveListForUser(env.DB, second.id, user.id)
    await unarchiveListForUser(env.DB, second.id, user.id)

    const res = await app.request('/all', { headers: { cookie } })
    const text = await res.text()
    const detailsStart = text.indexOf('<details')
    const detailsEnd = text.indexOf('</details>')
    const menuHtml = text.slice(detailsStart, detailsEnd)
    expect(menuHtml).toContain(`href="/lists/${second.id}"`)
    const archivedSection = menuHtml.indexOf('アーカイブ済み')
    const linkIndex = menuHtml.indexOf(`href="/lists/${second.id}"`)
    if (archivedSection !== -1) {
      expect(linkIndex).toBeLessThan(archivedSection)
    }
  })
})
