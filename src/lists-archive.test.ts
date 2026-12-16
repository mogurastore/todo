import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import { drizzle } from 'drizzle-orm/d1'
import { eq } from 'drizzle-orm'
import * as schema from '../auth-schema'
import app from './index'
import { ensureDefaultList, listListsForUser, listArchivedListsForUser, archiveListForUser } from './lib/lists'
import { TEST_SECRET } from './test/env'
import { createTestSession } from './test/session'

async function createUserSession(name: string) {
  const email = `${name.replace(/[^a-zA-Z0-9]/g, '')}-${crypto.randomUUID()}@example.com`
  const cookie = await createTestSession(env.DB, TEST_SECRET, { name, email })
  return { cookie, email }
}

describe('Seam A: archiveListForUser', () => {
  it('archives a non-default list keeping position and todos with subtasks', async () => {
    const orm = drizzle(env.DB, { schema })
    const { email } = await createUserSession('Archive Lib')
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'to-archive', isDefault: false, position: 'a1' })
      .returning()
    const [todo] = await orm
      .insert(schema.todo)
      .values({ listId: second.id, title: 'kept todo', position: 'a0' })
      .returning()
    await orm.insert(schema.subtask).values({ todoId: todo.id, title: 'kept sub', position: 'a0' })

    const archived = await archiveListForUser(env.DB, second.id, user.id)
    expect(archived?.isArchived).toBe(true)
    expect(archived?.position).toBe('a1')

    const [keptTodo] = await orm.select().from(schema.todo).where(eq(schema.todo.id, todo.id)).limit(1)
    expect(keptTodo.title).toBe('kept todo')
    const keptSubs = await orm.select().from(schema.subtask).where(eq(schema.subtask.todoId, todo.id))
    expect(keptSubs).toHaveLength(1)
  })

  it('hides archived from normal lists and shows in archived lists', async () => {
    const orm = drizzle(env.DB, { schema })
    const { email } = await createUserSession('Archive Lib Filter')
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'filter-me', isDefault: false, position: 'a1' })
      .returning()
    await archiveListForUser(env.DB, second.id, user.id)

    const normal = await listListsForUser(env.DB, user.id)
    expect(normal.map((l) => l.id)).not.toContain(second.id)
    const archivedLists = await listArchivedListsForUser(env.DB, user.id)
    expect(archivedLists.map((l) => l.id)).toContain(second.id)
  })

  it('refuses default list and unknown or other users list', async () => {
    const alice = await createUserSession('Archive Lib Alice')
    const bob = await createUserSession('Archive Lib Bob')
    const orm = drizzle(env.DB, { schema })
    const [aliceUser] = await orm.select().from(schema.user).where(eq(schema.user.email, alice.email)).limit(1)
    const [bobUser] = await orm.select().from(schema.user).where(eq(schema.user.email, bob.email)).limit(1)
    const aliceDef = await ensureDefaultList(env.DB, aliceUser.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: aliceUser.id, name: 'alice archive', isDefault: false, position: 'a1' })
      .returning()
    expect(await archiveListForUser(env.DB, aliceDef.id, aliceUser.id)).toBeNull()
    expect(await archiveListForUser(env.DB, 999999999, aliceUser.id)).toBeNull()
    expect(await archiveListForUser(env.DB, second.id, bobUser.id)).toBeNull()
  })
})

describe('Seam B: POST /lists/:id/archive', () => {
  it('archives and redirects to /all', async () => {
    const { cookie, email } = await createUserSession('Archive Http')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'archive-http', isDefault: false, position: 'a1' })
      .returning()
    const res = await app.request(`/lists/${second.id}/archive`, {
      method: 'POST',
      headers: { cookie },
    })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/all')

    const [row] = await orm.select().from(schema.list).where(eq(schema.list.id, second.id)).limit(1)
    expect(row.isArchived).toBe(true)
  })

  it('refuses default list and unknown or other users list', async () => {
    const alice = await createUserSession('Archive Http Alice')
    const bob = await createUserSession('Archive Http Bob')
    const orm = drizzle(env.DB, { schema })
    const [aliceUser] = await orm.select().from(schema.user).where(eq(schema.user.email, alice.email)).limit(1)
    const aliceDef = await ensureDefaultList(env.DB, aliceUser.id)

    const defRes = await app.request(`/lists/${aliceDef.id}/archive`, {
      method: 'POST',
      headers: { cookie: alice.cookie },
    })
    expect(defRes.status).toBe(400)
    expect(await defRes.text()).toContain('デフォルトのリストはアーカイブできません')

    const unknown = await app.request('/lists/999999999/archive', {
      method: 'POST',
      headers: { cookie: alice.cookie },
    })
    expect(unknown.status).toBe(404)

    const other = await app.request(`/lists/${aliceDef.id}/archive`, {
      method: 'POST',
      headers: { cookie: bob.cookie },
    })
    expect(other.status).toBe(404)
  })
})

describe('Seam C: archive UI', () => {
  it('links to /archived from menu and shows archived list on /archived', async () => {
    const { cookie, email } = await createUserSession('Archive UI')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'ui-archive', isDefault: false, position: 'a1' })
      .returning()
    await archiveListForUser(env.DB, second.id, user.id)

    const res = await app.request('/all', { headers: { cookie } })
    expect(res.status).toBe(200)
    const text = await res.text()
    const detailsStart = text.indexOf('<details')
    const detailsEnd = text.indexOf('</details>')
    const menuHtml = text.slice(detailsStart, detailsEnd)
    expect(menuHtml).toContain('href="/archived"')
    expect(menuHtml).not.toContain('ui-archive')

    const archivedRes = await app.request('/archived', { headers: { cookie } })
    expect(archivedRes.status).toBe(200)
    const archivedText = await archivedRes.text()
    expect(archivedText).toContain('href="/archived"')
    expect(archivedText).toContain(`href="/lists/${second.id}"`)
    expect(archivedText).toContain('ui-archive')
  })

  it('shows empty message on /archived when no lists are archived', async () => {
    const { cookie, email } = await createUserSession('Archive UI Empty')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)

    const archivedRes = await app.request('/archived', { headers: { cookie } })
    expect(archivedRes.status).toBe(200)
    const archivedText = await archivedRes.text()
    expect(archivedText).toContain('アーカイブ済みのリストはありません')
  })

  it('shows archive button and dialog on non-default list detail', async () => {
    const { cookie, email } = await createUserSession('Archive UI Detail')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    const def = await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'ui-archive-detail', isDefault: false, position: 'a1' })
      .returning()

    const secondPage = await app.request(`/lists/${second.id}`, { headers: { cookie } })
    const secondText = await secondPage.text()
    expect(secondText).toContain('アーカイブ')
    expect(secondText).toContain('list-archive-dialog')
    expect(secondText).toContain(`/lists/${second.id}/archive`)

    const defPage = await app.request(`/lists/${def.id}`, { headers: { cookie } })
    const defText = await defPage.text()
    expect(defText).not.toContain('list-archive-dialog')
  })
})
