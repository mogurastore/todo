import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import { drizzle } from 'drizzle-orm/d1'
import * as schema from '../../auth-schema'
import { ensureDefaultList } from './lists'
import { createTodo, getTodoForUser, listTodos, setTodoDone, updateTodo, validateTodoForm } from './todos'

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

describe('validateTodoForm dueDate', () => {
  it('accepts an empty due date as none', async () => {
    const list = await createListWithUser()
    const validated = validateTodoForm({ title: 'no due', dueDate: '' })
    expect(validated).toEqual({ data: { title: 'no due', dueDate: null } })
    const created = await createTodo(env.DB, list.id, 'no due')
    expect(created.dueDate).toBeNull()
  })

  it('accepts a valid and a past due date', () => {
    expect(validateTodoForm({ title: 'x', dueDate: '2026-12-10' })).toEqual({
      data: { title: 'x', dueDate: '2026-12-10' },
    })
    expect(validateTodoForm({ title: 'x', dueDate: '2000-01-01' })).toEqual({
      data: { title: 'x', dueDate: '2000-01-01' },
    })
  })

  it('rejects a non-existent calendar date', () => {
    const result = validateTodoForm({ title: 'x', dueDate: '2026-02-30' })
    expect('error' in result && result.error).toContain('YYYY-MM-DD')
  })

  it('updates and clears the due date', async () => {
    const list = await createListWithUser()
    const userId = list.userId
    const created = await createTodo(env.DB, list.id, 'with due')
    const updated = await updateTodo(env.DB, created.id, userId, {
      title: 'with due',
      dueDate: '2026-12-10',
    })
    expect(updated?.dueDate).toBe('2026-12-10')
    const fetched = await getTodoForUser(env.DB, created.id, userId)
    expect(fetched?.dueDate).toBe('2026-12-10')
    const cleared = await updateTodo(env.DB, created.id, userId, {
      title: 'with due',
      dueDate: null,
    })
    expect(cleared?.dueDate).toBeNull()
  })
})

describe('setTodoDone', () => {
  it('marks a todo as done and back to not done', async () => {
    const list = await createListWithUser()
    const created = await createTodo(env.DB, list.id, 'toggle me')
    expect(created.isDone).toBe(false)
    const done = await setTodoDone(env.DB, created.id, list.userId, true)
    expect(done?.isDone).toBe(true)
    const fetched = await getTodoForUser(env.DB, created.id, list.userId)
    expect(fetched?.isDone).toBe(true)
    const undone = await setTodoDone(env.DB, created.id, list.userId, false)
    expect(undone?.isDone).toBe(false)
  })

  it('returns null for another users todo', async () => {
    const list = await createListWithUser()
    const other = await createListWithUser()
    const created = await createTodo(env.DB, list.id, 'mine')
    const result = await setTodoDone(env.DB, created.id, other.userId, true)
    expect(result).toBeNull()
    const fetched = await getTodoForUser(env.DB, created.id, list.userId)
    expect(fetched?.isDone).toBe(false)
  })
})
