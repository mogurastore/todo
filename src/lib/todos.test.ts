import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import { drizzle } from 'drizzle-orm/d1'
import * as schema from '../../auth-schema'
import { ensureDefaultList } from './lists'
import { createTodo, getTodoForUser, listTodos, setTodoDone, todayDateString, updateTodo, validateTodoForm } from './todos'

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

describe('todayDateString', () => {
  it('returns the JST calendar date', () => {
    expect(todayDateString(new Date('2026-12-05T14:59:59Z'))).toBe('2026-12-05')
    expect(todayDateString(new Date('2026-12-05T15:00:00Z'))).toBe('2026-12-06')
  })
})

describe('createTodo position', () => {
  it('assigns the first key to the first todo', async () => {
    const list = await createListWithUser()
    const todo = await createTodo(env.DB, list.id, 'first')
    expect(todo.position).toBe('a0')
  })

  it('assigns decreasing keys to sequential todos', async () => {
    const list = await createListWithUser()
    const first = await createTodo(env.DB, list.id, 'first')
    const second = await createTodo(env.DB, list.id, 'second')
    const third = await createTodo(env.DB, list.id, 'third')
    expect(second.position! < first.position!).toBe(true)
    expect(third.position! < second.position!).toBe(true)
  })
})

describe('listTodos order', () => {
  it('returns newest todos first', async () => {
    const list = await createListWithUser()
    await createTodo(env.DB, list.id, 'first')
    await createTodo(env.DB, list.id, 'second')
    await createTodo(env.DB, list.id, 'third')
    const todos = await listTodos(env.DB, list.id)
    expect(todos.map((todo) => todo.title)).toEqual(['third', 'second', 'first'])
  })
})

describe('validateTodoForm dueDate', () => {
  it('accepts an empty due date as none', async () => {
    const list = await createListWithUser()
    const validated = validateTodoForm({ title: 'no due', dueDate: '' })
    expect(validated).toEqual({ data: { title: 'no due', memo: null, dueDate: null, isToday: false, recurrenceInterval: null, recurrenceUnit: null } })
    const created = await createTodo(env.DB, list.id, 'no due')
    expect(created.dueDate).toBeNull()
  })

  it('accepts a valid and a past due date', () => {
    expect(validateTodoForm({ title: 'x', dueDate: '2026-12-10' })).toEqual({
      data: { title: 'x', memo: null, dueDate: '2026-12-10', isToday: false, recurrenceInterval: null, recurrenceUnit: null },
    })
    expect(validateTodoForm({ title: 'x', dueDate: '2000-01-01' })).toEqual({
      data: { title: 'x', memo: null, dueDate: '2000-01-01', isToday: false, recurrenceInterval: null, recurrenceUnit: null },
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
      memo: null,
      dueDate: '2026-12-10',
      focusDate: null,
      recurrenceInterval: null,
      recurrenceUnit: null,
    })
    expect(updated?.dueDate).toBe('2026-12-10')
    const fetched = await getTodoForUser(env.DB, created.id, userId)
    expect(fetched?.dueDate).toBe('2026-12-10')
    const cleared = await updateTodo(env.DB, created.id, userId, {
      title: 'with due',
      memo: null,
      dueDate: null,
      focusDate: null,
      recurrenceInterval: null,
      recurrenceUnit: null,
    })
    expect(cleared?.dueDate).toBeNull()
  })
})

describe('validateTodoForm isToday', () => {
  it('parses a checked box as true and a missing box as false', () => {
    expect(validateTodoForm({ title: 'x', dueDate: '', isToday: 'on' })).toEqual({
      data: { title: 'x', memo: null, dueDate: null, isToday: true, recurrenceInterval: null, recurrenceUnit: null },
    })
    expect(validateTodoForm({ title: 'x', dueDate: '' })).toEqual({
      data: { title: 'x', memo: null, dueDate: null, isToday: false, recurrenceInterval: null, recurrenceUnit: null },
    })
  })
})

describe('updateTodo focusDate', () => {
  it('saves and clears the focus date', async () => {
    const list = await createListWithUser()
    const userId = list.userId
    const created = await createTodo(env.DB, list.id, 'focus me')
    expect(created.focusDate).toBeNull()
    const updated = await updateTodo(env.DB, created.id, userId, {
      title: 'focus me',
      memo: null,
      dueDate: null,
      focusDate: '2026-12-06',
      recurrenceInterval: null,
      recurrenceUnit: null,
    })
    expect(updated?.focusDate).toBe('2026-12-06')
    const cleared = await updateTodo(env.DB, created.id, userId, {
      title: 'focus me',
      memo: null,
      dueDate: null,
      focusDate: null,
      recurrenceInterval: null,
      recurrenceUnit: null,
    })
    expect(cleared?.focusDate).toBeNull()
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

describe('validateTodoForm memo', () => {  it('accepts a missing or blank memo as none', () => {
    expect(validateTodoForm({ title: 'x' })).toEqual({
      data: { title: 'x', memo: null, dueDate: null, isToday: false, recurrenceInterval: null, recurrenceUnit: null },
    })
    expect(validateTodoForm({ title: 'x', memo: '' })).toEqual({
      data: { title: 'x', memo: null, dueDate: null, isToday: false, recurrenceInterval: null, recurrenceUnit: null },
    })
    expect(validateTodoForm({ title: 'x', memo: '   \n  ' })).toEqual({
      data: { title: 'x', memo: null, dueDate: null, isToday: false, recurrenceInterval: null, recurrenceUnit: null },
    })
  })

  it('accepts multiline text and trims outer whitespace', () => {
    expect(validateTodoForm({ title: 'x', memo: '  one\ntwo\n  ' })).toEqual({
      data: { title: 'x', memo: 'one\ntwo', dueDate: null, isToday: false, recurrenceInterval: null, recurrenceUnit: null },
    })
  })

  it('rejects a memo that is too long', () => {
    const result = validateTodoForm({ title: 'x', memo: 'a'.repeat(5001) })
    expect('error' in result && result.error).toContain('メモは5000文字以内')
  })

  it('saves and clears the memo', async () => {
    const list = await createListWithUser()
    const userId = list.userId
    const created = await createTodo(env.DB, list.id, 'memo me')
    expect(created.memo).toBeNull()
    const updated = await updateTodo(env.DB, created.id, userId, {
      title: 'memo me',
      memo: 'one\ntwo',
      dueDate: null,
      focusDate: null,
      recurrenceInterval: null,
      recurrenceUnit: null,
    })
    expect(updated?.memo).toBe('one\ntwo')
    const fetched = await getTodoForUser(env.DB, created.id, userId)
    expect(fetched?.memo).toBe('one\ntwo')
    const cleared = await updateTodo(env.DB, created.id, userId, {
      title: 'memo me',
      memo: null,
      dueDate: null,
      focusDate: null,
      recurrenceInterval: null,
      recurrenceUnit: null,
    })
    expect(cleared?.memo).toBeNull()
  })
})

describe('validateTodoForm recurrence', () => {
  it('accepts empty recurrence as none', () => {
    expect(validateTodoForm({ title: 'x' })).toEqual({
      data: {
        title: 'x',
        memo: null,
        dueDate: null,
        isToday: false,
        recurrenceInterval: null,
        recurrenceUnit: null,
      },
    })
    expect(validateTodoForm({ title: 'x', recurrenceInterval: '', recurrenceUnit: '' })).toEqual({
      data: {
        title: 'x',
        memo: null,
        dueDate: null,
        isToday: false,
        recurrenceInterval: null,
        recurrenceUnit: null,
      },
    })
  })

  it('accepts a valid interval and unit pair', () => {
    expect(validateTodoForm({ title: 'x', recurrenceInterval: '1', recurrenceUnit: 'week' })).toEqual({
      data: {
        title: 'x',
        memo: null,
        dueDate: null,
        isToday: false,
        recurrenceInterval: 1,
        recurrenceUnit: 'week',
      },
    })
    expect(validateTodoForm({ title: 'x', recurrenceInterval: '99', recurrenceUnit: 'year' })).toEqual({
      data: {
        title: 'x',
        memo: null,
        dueDate: null,
        isToday: false,
        recurrenceInterval: 99,
        recurrenceUnit: 'year',
      },
    })
  })

  it('rejects a one-sided recurrence setting', () => {
    const onlyInterval = validateTodoForm({ title: 'x', recurrenceInterval: '1', recurrenceUnit: '' })
    expect('error' in onlyInterval && onlyInterval.error).toContain('繰り返しの単位を選択してください')
    const onlyUnit = validateTodoForm({ title: 'x', recurrenceInterval: '', recurrenceUnit: 'week' })
    expect('error' in onlyUnit && onlyUnit.error).toContain('繰り返しの間隔を入力してください')
  })

  it('rejects an out-of-range or non-integer interval', () => {
    for (const interval of ['0', '100', '1.5', 'abc']) {
      const result = validateTodoForm({ title: 'x', recurrenceInterval: interval, recurrenceUnit: 'week' })
      expect('error' in result && result.error).toContain('繰り返しの間隔は1から99の整数で入力してください')
    }
  })

  it('rejects an invalid unit', () => {
    const result = validateTodoForm({ title: 'x', recurrenceInterval: '1', recurrenceUnit: 'hour' })
    expect('error' in result && result.error).toContain('繰り返しの単位')
  })

  it('saves and clears the recurrence setting', async () => {
    const list = await createListWithUser()
    const userId = list.userId
    const created = await createTodo(env.DB, list.id, 'recurrence me')
    expect(created.recurrenceInterval).toBeNull()
    expect(created.recurrenceUnit).toBeNull()
    const updated = await updateTodo(env.DB, created.id, userId, {
      title: 'recurrence me',
      memo: null,
      dueDate: null,
      focusDate: null,
      recurrenceInterval: 1,
      recurrenceUnit: 'week',
    })
    expect(updated?.recurrenceInterval).toBe(1)
    expect(updated?.recurrenceUnit).toBe('week')
    const fetched = await getTodoForUser(env.DB, created.id, userId)
    expect(fetched?.recurrenceInterval).toBe(1)
    expect(fetched?.recurrenceUnit).toBe('week')
    const cleared = await updateTodo(env.DB, created.id, userId, {
      title: 'recurrence me',
      memo: null,
      dueDate: null,
      focusDate: null,
      recurrenceInterval: null,
      recurrenceUnit: null,
    })
    expect(cleared?.recurrenceInterval).toBeNull()
    expect(cleared?.recurrenceUnit).toBeNull()
  })
})
