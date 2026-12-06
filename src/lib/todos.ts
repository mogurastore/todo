import { and, asc, desc, eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { z } from 'zod'
import * as schema from '../../auth-schema'
import { positionAfter } from './ordering'

export const TODO_TITLE_MAX_LENGTH = 200

export type Todo = typeof schema.todo.$inferSelect

export const todoTitleSchema = z
  .string({ error: 'タイトルを入力してください' })
  .trim()
  .min(1, 'タイトルを入力してください')
  .max(TODO_TITLE_MAX_LENGTH, `タイトルは${TODO_TITLE_MAX_LENGTH}文字以内で入力してください`)

export const todoFormSchema = z.object({
  title: todoTitleSchema,
})

export type TodoForm = z.infer<typeof todoFormSchema>

export function validateTodoForm(input: unknown): { data: TodoForm } | { error: string; titleValue: string } {
  const parsed = todoFormSchema.safeParse(input)
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? 'タイトルを入力してください',
      titleValue: titleValueFrom(input),
    }
  }
  return { data: parsed.data }
}

function titleValueFrom(input: unknown): string {
  if (typeof input !== 'object' || input === null) {
    return ''
  }
  const title = (input as Record<string, unknown>)['title']
  return typeof title === 'string' ? title : ''
}

export async function listTodos(db: D1Database, listId: number): Promise<Todo[]> {
  const orm = drizzle(db, { schema })
  return orm
    .select()
    .from(schema.todo)
    .where(eq(schema.todo.listId, listId))
    .orderBy(asc(schema.todo.position), asc(schema.todo.id))
}

async function lastPosition(
  db: D1Database,
  listId: number,
): Promise<string | null | undefined> {
  const orm = drizzle(db, { schema })
  const [last] = await orm
    .select({ position: schema.todo.position })
    .from(schema.todo)
    .where(eq(schema.todo.listId, listId))
    .orderBy(desc(schema.todo.position))
    .limit(1)
  return last?.position
}

export async function createTodo(db: D1Database, listId: number, title: string): Promise<Todo> {
  const orm = drizzle(db, { schema })
  const [created] = await orm
    .insert(schema.todo)
    .values({ listId, title, position: positionAfter(await lastPosition(db, listId)) })
    .returning()
  return created
}

export async function getTodoForUser(
  db: D1Database,
  todoId: number,
  userId: number,
): Promise<Todo | null> {
  const orm = drizzle(db, { schema })
  const [row] = await orm
    .select({ todo: schema.todo })
    .from(schema.todo)
    .innerJoin(schema.list, eq(schema.todo.listId, schema.list.id))
    .where(and(eq(schema.todo.id, todoId), eq(schema.list.userId, userId)))
    .limit(1)
  return row?.todo ?? null
}

export async function updateTodoTitle(
  db: D1Database,
  todoId: number,
  userId: number,
  title: string,
): Promise<Todo | null> {
  const existing = await getTodoForUser(db, todoId, userId)
  if (!existing) {
    return null
  }
  const orm = drizzle(db, { schema })
  const [updated] = await orm
    .update(schema.todo)
    .set({ title })
    .where(and(eq(schema.todo.id, todoId), eq(schema.todo.listId, existing.listId)))
    .returning()
  return updated ?? null
}

export async function deleteTodo(
  db: D1Database,
  todoId: number,
  userId: number,
): Promise<boolean> {
  const existing = await getTodoForUser(db, todoId, userId)
  if (!existing) {
    return false
  }
  const orm = drizzle(db, { schema })
  await orm
    .delete(schema.todo)
    .where(and(eq(schema.todo.id, todoId), eq(schema.todo.listId, existing.listId)))
  return true
}
