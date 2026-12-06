import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import { drizzle } from 'drizzle-orm/d1'
import * as schema from '../../auth-schema'
import { ensureDefaultList } from './lists'
import { createTodo, listTodos } from './todos'

async function createListWithUser() {
  const orm = drizzle(env.DB, { schema })
  const now = new Date()
  const [user] = await orm
    .insert(schema.user)
    .values({
      name: 'Todo Position User',
      email: `todo-position-${crypto.randomUUID()}@example.com`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: schema.user.id })
  return ensureDefaultList(env.DB, user.id)
}

describe('createTodo position', () => {
  it('assigns the first key to the first todo', async () => {
    const list = await createListWithUser()
    const todo = await createTodo(env.DB, list.id, 'first')
    expect(todo.position).toBe('a0')
  })

  it('assigns increasing keys to sequential todos', async () => {
    const list = await createListWithUser()
    const first = await createTodo(env.DB, list.id, 'first')
    const second = await createTodo(env.DB, list.id, 'second')
    const third = await createTodo(env.DB, list.id, 'third')
    expect(second.position! > first.position!).toBe(true)
    expect(third.position! > second.position!).toBe(true)
  })
})

describe('listTodos order', () => {
  it('returns todos in position order', async () => {
    const list = await createListWithUser()
    await createTodo(env.DB, list.id, 'first')
    await createTodo(env.DB, list.id, 'second')
    await createTodo(env.DB, list.id, 'third')
    const todos = await listTodos(env.DB, list.id)
    expect(todos.map((todo) => todo.title)).toEqual(['first', 'second', 'third'])
  })
})
