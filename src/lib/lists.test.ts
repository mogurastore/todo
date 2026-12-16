import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import { drizzle } from 'drizzle-orm/d1'
import { count, eq } from 'drizzle-orm'
import * as schema from '../../auth-schema'
import { DEFAULT_LIST_NAME, archiveListForUser, deleteListForUser, ensureDefaultList, listArchivedListsForUser, listListsForUser, renameListForUser, unarchiveListForUser } from './lists'
import { createUserSession } from '../test/session'
async function createUser() {
  const orm = drizzle(env.DB, { schema })
  const now = new Date()
  const [inserted] = await orm
    .insert(schema.user)
    .values({
      name: 'List User',
      email: `list-${crypto.randomUUID()}@example.com`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: schema.user.id })
  return inserted.id
}

describe('ensureDefaultList', () => {
  it('creates a default list with isDefault true', async () => {
    const userId = await createUser()
    const list = await ensureDefaultList(env.DB, userId)
    expect(list.userId).toBe(userId)
    expect(list.name).toBe(DEFAULT_LIST_NAME)
    expect(list.isDefault).toBe(true)
  })

  it('assigns the first position key to the default list', async () => {
    const userId = await createUser()
    const list = await ensureDefaultList(env.DB, userId)
    expect(list.position).toBe('a0')
  })

  it('keeps the position on repeated calls', async () => {
    const userId = await createUser()
    const first = await ensureDefaultList(env.DB, userId)
    const second = await ensureDefaultList(env.DB, userId)
    expect(second.position).toBe(first.position)
  })

  it('is idempotent for the same user', async () => {
    const userId = await createUser()
    const first = await ensureDefaultList(env.DB, userId)
    const second = await ensureDefaultList(env.DB, userId)
    expect(second.id).toBe(first.id)
    const orm = drizzle(env.DB, { schema })
    const rows = await orm
      .select({ value: count() })
      .from(schema.list)
      .where(eq(schema.list.userId, userId))
    expect(rows[0].value).toBe(1)
  })

  it('rejects a second default list at the database level', async () => {
    const userId = await createUser()
    await ensureDefaultList(env.DB, userId)
    const orm = drizzle(env.DB, { schema })
    await expect(
      orm.insert(schema.list).values({ userId, name: 'dup', isDefault: true }),
    ).rejects.toThrow()
  })
})

describe('renameListForUser', () => {
  it('renames a non-default list', async () => {
    const orm = drizzle(env.DB, { schema })
    const { userId } = await createUserSession('Rename Lib')
    const user = { id: userId }
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'before', isDefault: false, position: 'a1' })
      .returning()
    const renamed = await renameListForUser(env.DB, second.id, user.id, 'after')
    expect(renamed?.name).toBe('after')
  })

  it('refuses to rename the default list', async () => {
    const orm = drizzle(env.DB, { schema })
    const { userId } = await createUserSession('Rename Lib Default')
    const user = { id: userId }
    const def = await ensureDefaultList(env.DB, user.id)
    const renamed = await renameListForUser(env.DB, def.id, user.id, 'changed')
    expect(renamed).toBeNull()
    const [kept] = await orm.select().from(schema.list).where(eq(schema.list.id, def.id)).limit(1)
    expect(kept.name).toBe(def.name)
  })

  it('returns null for unknown and other users list', async () => {
    const alice = await createUserSession('Rename Lib Alice')
    const bob = await createUserSession('Rename Lib Bob')
    const orm = drizzle(env.DB, { schema })
    await ensureDefaultList(env.DB, alice.userId)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: alice.userId, name: 'alice list', isDefault: false, position: 'a1' })
      .returning()
    expect(await renameListForUser(env.DB, 999999999, alice.userId, 'x')).toBeNull()
    expect(await renameListForUser(env.DB, second.id, bob.userId, 'x')).toBeNull()
  })
})

describe('archiveListForUser', () => {
  it('archives a non-default list keeping position and todos with subtasks', async () => {
    const orm = drizzle(env.DB, { schema })
    const { userId } = await createUserSession('Archive Lib')
    const user = { id: userId }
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
    const { userId } = await createUserSession('Archive Lib Filter')
    const user = { id: userId }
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
    const aliceDef = await ensureDefaultList(env.DB, alice.userId)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: alice.userId, name: 'alice archive', isDefault: false, position: 'a1' })
      .returning()
    expect(await archiveListForUser(env.DB, aliceDef.id, alice.userId)).toBeNull()
    expect(await archiveListForUser(env.DB, 999999999, alice.userId)).toBeNull()
    expect(await archiveListForUser(env.DB, second.id, bob.userId)).toBeNull()
  })
})

describe('deleteListForUser', () => {
  it('deletes a non-default list', async () => {
    const orm = drizzle(env.DB, { schema })
    const { userId } = await createUserSession('Delete Lib')
    const user = { id: userId }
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
    const { userId } = await createUserSession('Delete Lib Default')
    const user = { id: userId }
    const def = await ensureDefaultList(env.DB, user.id)
    expect(await deleteListForUser(env.DB, def.id, user.id)).toBe(false)
    const [kept] = await orm.select().from(schema.list).where(eq(schema.list.id, def.id)).limit(1)
    expect(kept.name).toBe(def.name)
  })

  it('returns false for unknown and other users list', async () => {
    const alice = await createUserSession('Delete Lib Alice')
    const bob = await createUserSession('Delete Lib Bob')
    const orm = drizzle(env.DB, { schema })
    await ensureDefaultList(env.DB, alice.userId)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: alice.userId, name: 'alice list', isDefault: false, position: 'a1' })
      .returning()
    expect(await deleteListForUser(env.DB, 999999999, alice.userId)).toBe(false)
    expect(await deleteListForUser(env.DB, second.id, bob.userId)).toBe(false)
  })

  it('deletes todos and subtasks in the list together', async () => {
    const orm = drizzle(env.DB, { schema })
    const { userId } = await createUserSession('Delete Lib Cascade')
    const user = { id: userId }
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

describe('unarchiveListForUser', () => {
  it('unarchives keeping position and returning to normal lists', async () => {
    const orm = drizzle(env.DB, { schema })
    const { userId } = await createUserSession('Unarchive Lib')
    const user = { id: userId }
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
    const aliceDef = await ensureDefaultList(env.DB, alice.userId)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: alice.userId, name: 'alice unarchive', isDefault: false, position: 'a1' })
      .returning()
    expect(await unarchiveListForUser(env.DB, second.id, alice.userId)).toBeNull()
    expect(await unarchiveListForUser(env.DB, aliceDef.id, alice.userId)).toBeNull()
    expect(await unarchiveListForUser(env.DB, 999999999, alice.userId)).toBeNull()
    await archiveListForUser(env.DB, second.id, alice.userId)
    expect(await unarchiveListForUser(env.DB, second.id, bob.userId)).toBeNull()
  })

  it('restores the original ordering', async () => {
    const orm = drizzle(env.DB, { schema })
    const { userId } = await createUserSession('Unarchive Order')
    const user = { id: userId }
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

describe('renameListForUser refuses archived', () => {
  it('returns null when renaming an archived list', async () => {
    const orm = drizzle(env.DB, { schema })
    const { userId } = await createUserSession('Guard Rename Lib')
    const user = { id: userId }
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
