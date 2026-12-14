import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import * as schema from '../../auth-schema'
import { ensureDefaultList } from './lists'
import { createTodo, setTodoDone } from './todos'
import {
  createSubtask,
  deleteSubtask,
  getSubtaskForUser,
  listSubtasks,
  parseSubtaskTitleOrThrow,
  setSubtaskDone,
  updateSubtaskTitle,
  validateSubtaskTitle,
} from './subtasks'

async function createListWithUser() {
  const orm = drizzle(env.DB, { schema })
  const now = new Date()
  const [user] = await orm
    .insert(schema.user)
    .values({
      name: 'Subtask User',
      email: `subtask-${crypto.randomUUID()}@example.com`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: schema.user.id })
  const list = await ensureDefaultList(env.DB, user.id)
  return list
}

describe('deleteTodo cascade', () => {
  it('removes subtasks with the parent', async () => {
    const list = await createListWithUser()
    const { createTodo, deleteTodo } = await import('./todos')
    const todo = await createTodo(env.DB, list.id, 'parent')
    await createSubtask(env.DB, todo.id, list.userId, 'child')
    expect(await deleteTodo(env.DB, todo.id, list.userId)).toBe(true)
    const orm = drizzle(env.DB, { schema })
    const rows = await orm.select().from(schema.subtask).where(eq(schema.subtask.todoId, todo.id))
    expect(rows).toEqual([])
  })
})

describe('validateSubtaskTitle', () => {
  it('accepts a normal title', () => {
    expect(validateSubtaskTitle({ title: 'buy milk' })).toEqual({ data: { title: 'buy milk' } })
  })

  it('rejects an empty title', () => {
    const result = validateSubtaskTitle({ title: '   ' })
    expect('error' in result && result.error).toContain('タイトルを入力してください')
  })

  it('rejects a title longer than 200 characters', () => {
    const result = validateSubtaskTitle({ title: 'a'.repeat(201) })
    expect('error' in result && result.error).toContain('200文字以内')
  })
})

describe('parseSubtaskTitleOrThrow', () => {
  it('returns the trimmed title', () => {
    expect(parseSubtaskTitleOrThrow('  buy milk  ')).toBe('buy milk')
  })

  it('throws on an empty or too-long title', () => {
    expect(() => parseSubtaskTitleOrThrow('   ')).toThrow('タイトルを入力してください')
    expect(() => parseSubtaskTitleOrThrow('a'.repeat(201))).toThrow('200文字以内')
  })
})

describe('createSubtask and listSubtasks', () => {
  it('creates subtasks and lists them newest first', async () => {
    const list = await createListWithUser()
    const todo = await createTodo(env.DB, list.id, 'parent')
    const first = await createSubtask(env.DB, todo.id, list.userId, 'first')
    const second = await createSubtask(env.DB, todo.id, list.userId, 'second')
    expect(first.position).toBe('a0')
    expect(second.position! < first.position!).toBe(true)
    const subtasks = await listSubtasks(env.DB, todo.id, list.userId)
    expect(subtasks.map((s) => s.title)).toEqual(['second', 'first'])
  })

  it('returns empty for another users todo', async () => {
    const list = await createListWithUser()
    const other = await createListWithUser()
    const todo = await createTodo(env.DB, list.id, 'mine')
    await createSubtask(env.DB, todo.id, list.userId, 'secret')
    expect(await listSubtasks(env.DB, todo.id, other.userId)).toEqual([])
  })
})

describe('setSubtaskDone', () => {
  it('toggles done independently from parent', async () => {
    const list = await createListWithUser()
    const todo = await createTodo(env.DB, list.id, 'parent')
    const sub = await createSubtask(env.DB, todo.id, list.userId, 'child')
    expect(sub.isDone).toBe(false)
    const done = await setSubtaskDone(env.DB, sub.id, list.userId, true)
    expect(done?.isDone).toBe(true)
    const parent = await createTodo(env.DB, list.id, 'check parent')
    expect(parent.isDone).toBe(false)
  })
})

describe('updateSubtaskTitle and deleteSubtask', () => {
  it('renames and deletes', async () => {
    const list = await createListWithUser()
    const todo = await createTodo(env.DB, list.id, 'parent')
    const sub = await createSubtask(env.DB, todo.id, list.userId, 'old')
    const renamed = await updateSubtaskTitle(env.DB, sub.id, list.userId, 'new')
    expect(renamed?.title).toBe('new')
    expect(await getSubtaskForUser(env.DB, sub.id, list.userId)).not.toBeNull()
    expect(await deleteSubtask(env.DB, sub.id, list.userId)).toBe(true)
    expect(await getSubtaskForUser(env.DB, sub.id, list.userId)).toBeNull()
  })
})

describe('recurrence copies subtasks unchecked', () => {
  it('spawns subtasks as not done', async () => {
    const list = await createListWithUser()
    const todo = await createTodo(env.DB, list.id, `repeat ${crypto.randomUUID()}`)
    const { updateTodo } = await import('./todos')
    await updateTodo(env.DB, todo.id, list.userId, {
      title: todo.title,
      memo: null,
      dueDate: '2026-12-10',
      focusDate: null,
      recurrenceInterval: 1,
      recurrenceUnit: 'day',
      recurrenceWeekdays: null,
    })
    await createSubtask(env.DB, todo.id, list.userId, 'child1')
    const doneChild = await createSubtask(env.DB, todo.id, list.userId, 'child2')
    await setSubtaskDone(env.DB, doneChild.id, list.userId, true)
    await setTodoDone(env.DB, todo.id, list.userId, true)

    const orm = drizzle(env.DB, { schema })
    const { eq } = await import('drizzle-orm')
    const children = await orm.select().from(schema.todo).where(eq(schema.todo.spawnedFromId, todo.id))
    expect(children).toHaveLength(1)
    const spawnedSubs = await listSubtasks(env.DB, children[0].id, list.userId)
    expect(spawnedSubs.map((s) => s.title).sort()).toEqual(['child1', 'child2'])
    expect(spawnedSubs.every((s) => s.isDone === false)).toBe(true)
  })
})

describe('countSubtasksByTodoIds', () => {
  it('returns total and done per todo in one call', async () => {
    const list = await createListWithUser()
    const todoA = await createTodo(env.DB, list.id, `parent-a ${crypto.randomUUID()}`)
    const todoB = await createTodo(env.DB, list.id, `parent-b ${crypto.randomUUID()}`)
    await createSubtask(env.DB, todoA.id, list.userId, 'a1')
    const a2 = await createSubtask(env.DB, todoA.id, list.userId, 'a2')
    await setSubtaskDone(env.DB, a2.id, list.userId, true)
    await createSubtask(env.DB, todoB.id, list.userId, 'b1')

    const { countSubtasksByTodoIds } = await import('./subtasks')
    const counts = await countSubtasksByTodoIds(env.DB, [todoA.id, todoB.id])
    expect(counts.get(todoA.id)).toEqual({ total: 2, done: 1 })
    expect(counts.get(todoB.id)).toEqual({ total: 1, done: 0 })
  })

  it('returns empty for empty ids and omits todos without subtasks', async () => {
    const list = await createListWithUser()
    const todo = await createTodo(env.DB, list.id, `parent-empty ${crypto.randomUUID()}`)
    const { countSubtasksByTodoIds } = await import('./subtasks')
    expect(await countSubtasksByTodoIds(env.DB, [])).toEqual(new Map())
    expect(await countSubtasksByTodoIds(env.DB, [todo.id])).toEqual(new Map())
  })
})
