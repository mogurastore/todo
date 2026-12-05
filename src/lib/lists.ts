import { and, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import * as schema from '../../auth-schema'

export const DEFAULT_LIST_NAME = 'デフォルト'

export async function ensureDefaultList(db: D1Database, userId: number) {
  const orm = drizzle(db, { schema })
  const existing = await orm
    .select()
    .from(schema.list)
    .where(and(eq(schema.list.userId, userId), eq(schema.list.isDefault, true)))
    .limit(1)
  if (existing.length > 0) {
    return existing[0]
  }
  try {
    const [created] = await orm
      .insert(schema.list)
      .values({ userId, name: DEFAULT_LIST_NAME, isDefault: true })
      .returning()
    return created
  } catch {
    const raced = await orm
      .select()
      .from(schema.list)
      .where(and(eq(schema.list.userId, userId), eq(schema.list.isDefault, true)))
      .limit(1)
    if (raced.length > 0) {
      return raced[0]
    }
    throw new Error('ensureDefaultList failed')
  }
}
