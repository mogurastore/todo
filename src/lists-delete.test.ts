import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import { drizzle } from 'drizzle-orm/d1'
import { eq } from 'drizzle-orm'
import * as schema from '../auth-schema'
import app from './index'
import { ensureDefaultList, deleteListForUser } from './lib/lists'
import { TEST_SECRET } from './test/env'
import { createTestSession } from './test/session'

async function createUserSession(name: string) {
  const email = `${name.replace(/[^a-zA-Z0-9]/g, '')}-${crypto.randomUUID()}@example.com`
  const cookie = await createTestSession(env.DB, TEST_SECRET, { name, email })
  return { cookie, email }
}

describe('Seam A: deleteListForUser', () => {
  it('deletes a non-default list', async () => {
    const orm = drizzle(env.DB, { schema })
    const { email } = await createUserSession('Delete Lib')
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'to-delete', isDefault: false, position: 'a1' })
      .returning()
    const deleted = await deleteListForUser(env.DB, second.id, user.id)
    expect(deleted).toBe(true)
    const rows = await orm.select().from(schema.list).where(eq(schema.list.id, second.id)).limit(1)
    expect(rows).toHaveLength(0)
  })

  it('refuses to delete the default list', async () => {
    const orm = drizzle(env.DB, { schema })
    const { email } = await createUserSession('Delete Lib Default')
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    const def = await ensureDefaultList(env.DB, user.id)
    expect(await deleteListForUser(env.DB, def.id, user.id)).toBe(false)
    const [kept] = await orm.select().from(schema.list).where(eq(schema.list.id, def.id)).limit(1)
    expect(kept.name).toBe(def.name)
  })

  it('returns false for unknown and other users list', async () => {
    const alice = await createUserSession('Delete Lib Alice')
    const bob = await createUserSession('Delete Lib Bob')
    const orm = drizzle(env.DB, { schema })
    const [aliceUser] = await orm.select().from(schema.user).where(eq(schema.user.email, alice.email)).limit(1)
    const [bobUser] = await orm.select().from(schema.user).where(eq(schema.user.email, bob.email)).limit(1)
    await ensureDefaultList(env.DB, aliceUser.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: aliceUser.id, name: 'alice list', isDefault: false, position: 'a1' })
      .returning()
    expect(await deleteListForUser(env.DB, 999999999, aliceUser.id)).toBe(false)
    expect(await deleteListForUser(env.DB, second.id, bobUser.id)).toBe(false)
  })

  it('deletes todos and subtasks in the list together', async () => {
    const orm = drizzle(env.DB, { schema })
    const { email } = await createUserSession('Delete Lib Cascade')
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'cascade', isDefault: false, position: 'a1' })
      .returning()
    const [todo] = await orm
      .insert(schema.todo)
      .values({ listId: second.id, title: 'todo in deleted list', position: 'a0' })
      .returning()
    await orm.insert(schema.subtask).values({ todoId: todo.id, title: 'sub', position: 'a0' })
    expect(await deleteListForUser(env.DB, second.id, user.id)).toBe(true)
    expect(await orm.select().from(schema.todo).where(eq(schema.todo.id, todo.id))).toHaveLength(0)
    expect(await orm.select().from(schema.subtask).where(eq(schema.subtask.todoId, todo.id))).toHaveLength(0)
  })
})

describe('Seam B: POST /lists/:id/delete', () => {
  it('deletes and redirects to /all', async () => {
    const { cookie, email } = await createUserSession('Delete Http')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'delete-http', isDefault: false, position: 'a1' })
      .returning()
    const res = await app.request(`/lists/${second.id}/delete`, {
      method: 'POST',
      headers: { cookie },
    })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/all')
    const detail = await app.request(`/lists/${second.id}`, { headers: { cookie } })
    expect(detail.status).toBe(404)
  })

  it('refuses default list and unknown or other users list', async () => {
    const alice = await createUserSession('Delete Http Alice')
    const bob = await createUserSession('Delete Http Bob')
    const orm = drizzle(env.DB, { schema })
    const [aliceUser] = await orm.select().from(schema.user).where(eq(schema.user.email, alice.email)).limit(1)
    const aliceDef = await ensureDefaultList(env.DB, aliceUser.id)

    const defRes = await app.request(`/lists/${aliceDef.id}/delete`, {
      method: 'POST',
      headers: { cookie: alice.cookie },
    })
    expect(defRes.status).toBe(400)
    expect(await defRes.text()).toContain('デフォルトのリストは削除できません')

    const unknown = await app.request('/lists/999999999/delete', {
      method: 'POST',
      headers: { cookie: alice.cookie },
    })
    expect(unknown.status).toBe(404)

    const other = await app.request(`/lists/${aliceDef.id}/delete`, {
      method: 'POST',
      headers: { cookie: bob.cookie },
    })
    expect(other.status).toBe(404)
  })
})

describe('Seam C: GET /lists/:id delete UI', () => {
  it('shows delete button only for non-default lists with notice', async () => {
    const { cookie, email } = await createUserSession('Delete UI')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    const def = await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'ui-delete', isDefault: false, position: 'a1' })
      .returning()

    const secondPage = await app.request(`/lists/${second.id}`, { headers: { cookie } })
    const secondText = await secondPage.text()
    expect(secondText).toContain('削除')
    expect(secondText).toContain('list-delete-dialog')
    expect(secondText).toContain(`/lists/${second.id}/delete`)
    expect(secondText).toContain('リスト内のTodoもすべて削除されます')

    const defPage = await app.request(`/lists/${def.id}`, { headers: { cookie } })
    const defText = await defPage.text()
    expect(defText).not.toContain('list-delete-dialog')
  })
})
