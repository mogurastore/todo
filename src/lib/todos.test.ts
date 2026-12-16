import { describe, expect, it } from 'vitest'
import { createListWithUser } from '../test/session'
import { env } from 'cloudflare:workers'
import { drizzle } from 'drizzle-orm/d1'
import * as schema from '../../auth-schema'
import { createTodo, getTodoForUser, listTodos, listTodosForUser, setTodoDone, todayDateString, updateTodo, validateTodoForm } from './todos'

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
    expect(validated).toEqual({ data: { title: 'no due', memo: null, dueDate: null, isToday: false, recurrenceInterval: null, recurrenceUnit: null, recurrenceWeekdays: null } })
    const created = await createTodo(env.DB, list.id, 'no due')
    expect(created.dueDate).toBeNull()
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
      recurrenceWeekdays: null,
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
      recurrenceWeekdays: null,
    })
    expect(cleared?.dueDate).toBeNull()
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
      recurrenceWeekdays: null,
    })
    expect(updated?.focusDate).toBe('2026-12-06')
    const cleared = await updateTodo(env.DB, created.id, userId, {
      title: 'focus me',
      memo: null,
      dueDate: null,
      focusDate: null,
      recurrenceInterval: null,
      recurrenceUnit: null,
      recurrenceWeekdays: null,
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
describe('validateTodoForm memo', () => {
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
      recurrenceWeekdays: null,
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
      recurrenceWeekdays: null,
    })
    expect(cleared?.memo).toBeNull()
  })
})
describe('validateTodoForm recurrence', () => {
  it('saves and clears the recurrence setting', async () => {
    const list = await createListWithUser()
    const userId = list.userId
    const created = await createTodo(env.DB, list.id, 'recurrence me')
    expect(created.recurrenceInterval).toBeNull()
    expect(created.recurrenceUnit).toBeNull()
    const updated = await updateTodo(env.DB, created.id, userId, {
      title: 'recurrence me',
      memo: null,
      dueDate: '2026-12-10',
      focusDate: null,
      recurrenceInterval: 1,
      recurrenceUnit: 'week',
      recurrenceWeekdays: null,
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
      recurrenceWeekdays: null,
    })
    expect(cleared?.recurrenceInterval).toBeNull()
    expect(cleared?.recurrenceUnit).toBeNull()
  })
})
describe('setTodoDone recurrence', () => {
  it('spawns the next todo on check', async () => {
    const list = await createListWithUser()
    const created = await createTodo(env.DB, list.id, `repeat ${crypto.randomUUID()}`)
    await updateTodo(env.DB, created.id, list.userId, {
      title: created.title,
      memo: 'keep me',
      dueDate: '2026-12-10',
      focusDate: null,
      recurrenceInterval: 1,
      recurrenceUnit: 'week',
      recurrenceWeekdays: null,
    })
    const done = await setTodoDone(env.DB, created.id, list.userId, true)
    expect(done?.isDone).toBe(true)

    const todos = await listTodos(env.DB, list.id)
    const spawned = todos.filter((todo) => todo.spawnedFromId === created.id)
    expect(spawned).toHaveLength(1)
    expect(spawned[0].title).toBe(created.title)
    expect(spawned[0].memo).toBe('keep me')
    expect(spawned[0].dueDate).toBe('2026-12-17')
    expect(spawned[0].isDone).toBe(false)
    expect(spawned[0].focusDate).toBeNull()
    expect(spawned[0].recurrenceInterval).toBe(1)
    expect(spawned[0].recurrenceUnit).toBe('week')
  })

  it('spawns the next selected weekday for weekly recurrence', async () => {
    const list = await createListWithUser()
    const created = await createTodo(env.DB, list.id, `repeat weekdays ${crypto.randomUUID()}`)
    await updateTodo(env.DB, created.id, list.userId, {
      title: created.title,
      memo: null,
      dueDate: '2026-12-14',
      focusDate: null,
      recurrenceInterval: 1,
      recurrenceUnit: 'week',
      recurrenceWeekdays: 42,
    })
    await setTodoDone(env.DB, created.id, list.userId, true)

    const todos = await listTodos(env.DB, list.id)
    const spawned = todos.filter((todo) => todo.spawnedFromId === created.id)
    expect(spawned).toHaveLength(1)
    expect(spawned[0].dueDate).toBe('2026-12-16')
    expect(spawned[0].recurrenceWeekdays).toBe(42)
  })

  it('does not spawn twice on re-check', async () => {
    const list = await createListWithUser()
    const created = await createTodo(env.DB, list.id, `repeat twice ${crypto.randomUUID()}`)
    await updateTodo(env.DB, created.id, list.userId, {
      title: created.title,
      memo: null,
      dueDate: '2026-12-10',
      focusDate: null,
      recurrenceInterval: 1,
      recurrenceUnit: 'day',
      recurrenceWeekdays: null,
    })
    await setTodoDone(env.DB, created.id, list.userId, true)
    await setTodoDone(env.DB, created.id, list.userId, false)
    await setTodoDone(env.DB, created.id, list.userId, true)
    await setTodoDone(env.DB, created.id, list.userId, false)
    await setTodoDone(env.DB, created.id, list.userId, true)

    const todos = await listTodos(env.DB, list.id)
    expect(todos.filter((todo) => todo.spawnedFromId === created.id)).toHaveLength(1)
  })

  it('keeps the spawned todo on uncheck', async () => {
    const list = await createListWithUser()
    const created = await createTodo(env.DB, list.id, `repeat undo ${crypto.randomUUID()}`)
    await updateTodo(env.DB, created.id, list.userId, {
      title: created.title,
      memo: null,
      dueDate: '2026-12-10',
      focusDate: null,
      recurrenceInterval: 1,
      recurrenceUnit: 'day',
      recurrenceWeekdays: null,
    })
    await setTodoDone(env.DB, created.id, list.userId, true)
    let todos = await listTodos(env.DB, list.id)
    expect(todos.filter((todo) => todo.spawnedFromId === created.id)).toHaveLength(1)

    await setTodoDone(env.DB, created.id, list.userId, false)
    todos = await listTodos(env.DB, list.id)
    expect(todos.filter((todo) => todo.spawnedFromId === created.id)).toHaveLength(1)
  })

  it('does not spawn without a due date or recurrence', async () => {
    const list = await createListWithUser()
    const plain = await createTodo(env.DB, list.id, `plain ${crypto.randomUUID()}`)
    await setTodoDone(env.DB, plain.id, list.userId, true)
    let todos = await listTodos(env.DB, list.id)
    expect(todos.filter((todo) => todo.spawnedFromId === plain.id)).toHaveLength(0)

    const noDue = await createTodo(env.DB, list.id, `no due ${crypto.randomUUID()}`)
    await updateTodo(env.DB, noDue.id, list.userId, {
      title: noDue.title,
      memo: null,
      dueDate: null,
      focusDate: null,
      recurrenceInterval: null,
      recurrenceUnit: null,
      recurrenceWeekdays: null,
    })
    await setTodoDone(env.DB, noDue.id, list.userId, true)
    todos = await listTodos(env.DB, list.id)
    expect(todos.filter((todo) => todo.spawnedFromId === noDue.id)).toHaveLength(0)
  })
})
describe('listTodosForUser', () => {
  it('returns todos across all lists of the user', async () => {
    const list = await createListWithUser()
    const orm = drizzle(env.DB, { schema })
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: list.userId, name: 'second', isDefault: false, position: 'a1' })
      .returning()
    await createTodo(env.DB, list.id, 'from-default')
    await createTodo(env.DB, second.id, 'from-second')
    const todos = await listTodosForUser(env.DB, list.userId)
    expect(todos.map((todo) => todo.title).sort()).toEqual(['from-default', 'from-second'])
  })

  it('filters by focusDate across lists', async () => {
    const list = await createListWithUser()
    const orm = drizzle(env.DB, { schema })
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: list.userId, name: 'second-focus', isDefault: false, position: 'a1' })
      .returning()
    const today = todayDateString(new Date())
    await createTodo(env.DB, list.id, 'focus-default', today)
    await createTodo(env.DB, second.id, 'plain-second')
    const todos = await listTodosForUser(env.DB, list.userId, { focusDate: today })
    expect(todos.map((todo) => todo.title)).toEqual(['focus-default'])
  })
})
