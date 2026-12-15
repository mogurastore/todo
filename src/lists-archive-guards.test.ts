import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import { drizzle } from 'drizzle-orm/d1'
import { eq } from 'drizzle-orm'
import * as schema from '../auth-schema'
import app from './index'
import { archiveListForUser, ensureDefaultList, renameListForUser } from './lib/lists'
import { TEST_SECRET } from './test/env'
import { createTestSession } from './test/session'

function formBody(params: Record<string, string>) {
  return new URLSearchParams(params).toString()
}

async function createUserSession(name: string) {
  const email = `${name.replace(/[^a-zA-Z0-9]/g, '')}-${crypto.randomUUID()}@example.com`
  const cookie = await createTestSession(env.DB, TEST_SECRET, { name, email })
  return { cookie, email }
}

describe('Seam A: rename refuses archived', () => {
  it('returns null when renaming an archived list', async () => {
    const orm = drizzle(env.DB, { schema })
    const { email } = await createUserSession('Guard Rename Lib')
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'archived-rename', isDefault: false, position: 'a1' })
      .returning()
    await archiveListForUser(env.DB, second.id, user.id)
    expect(await renameListForUser(env.DB, second.id, user.id, 'changed')).toBeNull()
    const [kept] = await orm.select().from(schema.list).where(eq(schema.list.id, second.id)).limit(1)
    expect(kept.name).toBe('archived-rename')
  })
})

describe('Seam B: POST /lists/:id/rename refuses archived', () => {
  it('rejects rename while archived and allows after unarchive', async () => {
    const { cookie, email } = await createUserSession('Guard Rename Http')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'guard-rename-http', isDefault: false, position: 'a1' })
      .returning()
    await archiveListForUser(env.DB, second.id, user.id)

    const blocked = await app.request(`/lists/${second.id}/rename`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ name: 'changed' }),
    })
    expect(blocked.status).toBe(400)
    expect(await blocked.text()).toContain('アーカイブ中')

    const { unarchiveListForUser } = await import('./lib/lists')
    await unarchiveListForUser(env.DB, second.id, user.id)

    const allowed = await app.request(`/lists/${second.id}/rename`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ name: 'changed-after' }),
    })
    expect(allowed.status).toBe(302)
    const detail = await app.request(`/lists/${second.id}`, { headers: { cookie } })
    expect(await detail.text()).toContain('changed-after')
  })
})

describe('Seam B: POST /todos refuses archived target', () => {
  it('rejects creation into an archived list', async () => {
    const { cookie, email } = await createUserSession('Guard Create Http')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'guard-create', isDefault: false, position: 'a1' })
      .returning()
    await archiveListForUser(env.DB, second.id, user.id)

    const title = `blocked create ${crypto.randomUUID()}`
    const res = await app.request('/todos', {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title, returnTo: `/lists/${second.id}` }),
    })
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('アーカイブ中')

    const rows = await orm.select().from(schema.todo).where(eq(schema.todo.listId, second.id))
    expect(rows).toHaveLength(0)
  })
})

describe('Seam B: POST /todos/:id/edit refuses archived', () => {
  it('rejects editing a todo in an archived list', async () => {    const { cookie, email } = await createUserSession('Guard Edit Archived')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'guard-edit', isDefault: false, position: 'a1' })
      .returning()
    const { createTodo } = await import('./lib/todos')
    const todo = await createTodo(env.DB, second.id, 'edit me')
    await archiveListForUser(env.DB, second.id, user.id)

    const res = await app.request(`/todos/${todo.id}/edit`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title: 'changed' }),
    })
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('アーカイブ中')

    const [kept] = await orm.select().from(schema.todo).where(eq(schema.todo.id, todo.id)).limit(1)
    expect(kept.title).toBe('edit me')
  })

  it('rejects moving a todo into an archived list', async () => {
    const { cookie, email } = await createUserSession('Guard Move Archived')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [active] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'guard-move-active', isDefault: false, position: 'a1' })
      .returning()
    const [archived] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'guard-move-archived', isDefault: false, position: 'a2' })
      .returning()
    const { createTodo } = await import('./lib/todos')
    const todo = await createTodo(env.DB, active.id, 'move me')
    await archiveListForUser(env.DB, archived.id, user.id)

    const res = await app.request(`/todos/${todo.id}/edit`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title: 'move me', listId: String(archived.id) }),
    })
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('アーカイブ中')

    const [kept] = await orm.select().from(schema.todo).where(eq(schema.todo.id, todo.id)).limit(1)
    expect(kept.listId).toBe(active.id)
  })
})

describe('Seam B: POST /lists/:id/delete allows archived with cascade', () => {
  it('deletes an archived list with todos and subtasks', async () => {
    const { cookie, email } = await createUserSession('Guard Delete Archived')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'guard-delete-archived', isDefault: false, position: 'a1' })
      .returning()
    const [todo] = await orm
      .insert(schema.todo)
      .values({ listId: second.id, title: 'todo in archived', position: 'a0' })
      .returning()
    await orm.insert(schema.subtask).values({ todoId: todo.id, title: 'sub', position: 'a0' })
    await archiveListForUser(env.DB, second.id, user.id)

    const res = await app.request(`/lists/${second.id}/delete`, {
      method: 'POST',
      headers: { cookie },
    })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/all')
    expect(await orm.select().from(schema.list).where(eq(schema.list.id, second.id))).toHaveLength(0)
    expect(await orm.select().from(schema.todo).where(eq(schema.todo.id, todo.id))).toHaveLength(0)
    expect(await orm.select().from(schema.subtask).where(eq(schema.subtask.todoId, todo.id))).toHaveLength(0)
  })

  it('refuses other users list and unknown with 404', async () => {
    const alice = await createUserSession('Guard Delete Alice')
    const bob = await createUserSession('Guard Delete Bob')
    const orm = drizzle(env.DB, { schema })
    const [aliceUser] = await orm.select().from(schema.user).where(eq(schema.user.email, alice.email)).limit(1)
    await ensureDefaultList(env.DB, aliceUser.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: aliceUser.id, name: 'alice delete guard', isDefault: false, position: 'a1' })
      .returning()

    const other = await app.request(`/lists/${second.id}/delete`, {
      method: 'POST',
      headers: { cookie: bob.cookie },
    })
    expect(other.status).toBe(404)

    const unknown = await app.request('/lists/999999999/delete', {
      method: 'POST',
      headers: { cookie: alice.cookie },
    })
    expect(unknown.status).toBe(404)
  })
})

describe('Seam C: archived detail is read-only', () => {
  it('hides rename and create form but keeps unarchive and delete', async () => {
    const { cookie, email } = await createUserSession('Guard UI Readonly')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'guard-ui-readonly', isDefault: false, position: 'a1' })
      .returning()
    await archiveListForUser(env.DB, second.id, user.id)

    const res = await app.request(`/lists/${second.id}`, { headers: { cookie } })
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).not.toContain('list-rename-dialog')
    expect(text).not.toContain('名前を変更')
    expect(text).not.toContain('action="/todos"')
    expect(text).not.toContain('todo-two-line-edit')
    expect(text).toContain('アーカイブ解除')
    expect(text).toContain('list-unarchive-dialog')
    expect(text).toContain(`/lists/${second.id}/unarchive`)
    expect(text).toContain('list-delete-dialog')
    expect(text).toContain(`/lists/${second.id}/delete`)
  })
})

describe('Seam B: archived read-only mutations', () => {
  it('rejects GET edit for a todo in an archived list', async () => {
    const { cookie, email } = await createUserSession('Guard Get Edit Archived')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'guard-get-edit', isDefault: false, position: 'a1' })
      .returning()
    const { createTodo } = await import('./lib/todos')
    const todo = await createTodo(env.DB, second.id, 'get edit me')
    await archiveListForUser(env.DB, second.id, user.id)

    const res = await app.request(`/todos/${todo.id}/edit`, { headers: { cookie } })
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('アーカイブ中')
  })

  it('rejects toggle for a todo in an archived list', async () => {
    const { cookie, email } = await createUserSession('Guard Toggle Archived')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'guard-toggle', isDefault: false, position: 'a1' })
      .returning()
    const { createTodo } = await import('./lib/todos')
    const todo = await createTodo(env.DB, second.id, 'toggle me')
    await archiveListForUser(env.DB, second.id, user.id)

    const res = await app.request(`/todos/${todo.id}/toggle`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ returnTo: `/lists/${second.id}` }),
    })
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('アーカイブ中')

    const [kept] = await orm.select().from(schema.todo).where(eq(schema.todo.id, todo.id)).limit(1)
    expect(kept.isDone).toBe(false)
  })

  it('rejects single todo delete in an archived list', async () => {
    const { cookie, email } = await createUserSession('Guard Todo Delete Archived')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'guard-todo-delete', isDefault: false, position: 'a1' })
      .returning()
    const { createTodo } = await import('./lib/todos')
    const todo = await createTodo(env.DB, second.id, 'do not delete me')
    await archiveListForUser(env.DB, second.id, user.id)

    const res = await app.request(`/todos/${todo.id}/delete`, {
      method: 'POST',
      headers: { cookie },
    })
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('アーカイブ中')

    expect(await orm.select().from(schema.todo).where(eq(schema.todo.id, todo.id))).toHaveLength(1)
  })
})
