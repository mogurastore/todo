import { and, asc, desc, eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import * as schema from '../../auth-schema'
import { positionAfter } from './ordering'

export type List = typeof schema.list.$inferSelect

export const DEFAULT_LIST_NAME = 'デフォルト'

async function lastPosition(db: D1Database, userId: number): Promise<string | null | undefined> {
  const orm = drizzle(db, { schema })
  const [last] = await orm
    .select({ position: schema.list.position })
    .from(schema.list)
    .where(eq(schema.list.userId, userId))
    .orderBy(desc(schema.list.position))
    .limit(1)
  return last?.position
}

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
      .values({ userId, name: DEFAULT_LIST_NAME, isDefault: true, position: positionAfter(await lastPosition(db, userId)) })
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

export async function listListsForUser(db: D1Database, userId: number): Promise<List[]> {
  const orm = drizzle(db, { schema })
  return orm
    .select()
    .from(schema.list)
    .where(eq(schema.list.userId, userId))
    .orderBy(sql`${schema.list.position} IS NULL`, asc(schema.list.position), asc(schema.list.id))
}

export async function getListForUser(db: D1Database, listId: number, userId: number): Promise<List | null> {
  const orm = drizzle(db, { schema })
  const [row] = await orm
    .select()
    .from(schema.list)
    .where(and(eq(schema.list.id, listId), eq(schema.list.userId, userId)))
    .limit(1)
  return row ?? null
}
