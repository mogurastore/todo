import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import { drizzle } from 'drizzle-orm/d1'
import { count, eq } from 'drizzle-orm'
import * as schema from '../../auth-schema'
import { DEFAULT_LIST_NAME, ensureDefaultList } from './lists'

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
      orm.insert(schema.list).values({ userId, name: 'dup', isDefault: true, position: 'a1' }),
    ).rejects.toThrow()
  })
})
