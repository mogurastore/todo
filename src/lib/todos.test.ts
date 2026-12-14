import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import { drizzle } from 'drizzle-orm/d1'
import * as schema from '../../auth-schema'
import { ensureDefaultList } from './lists'
import { createTodo, getTodoForUser, listTodos, listTodosForUser, setTodoDone, todayDateString, updateTodo, validateTodoForm, advanceDueDate, advanceWeeklyDueDate } from './todos'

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
    expect(validated).toEqual({ data: { title: 'no due', memo: null, dueDate: null, isToday: false, recurrenceInterval: null, recurrenceUnit: null, recurrenceWeekdays: null } })
    const created = await createTodo(env.DB, list.id, 'no due')
    expect(created.dueDate).toBeNull()
  })

  it('accepts a valid and a past due date', () => {
    expect(validateTodoForm({ title: 'x', dueDate: '2026-12-10' })).toEqual({
      data: { title: 'x', memo: null, dueDate: '2026-12-10', isToday: false, recurrenceInterval: null, recurrenceUnit: null, recurrenceWeekdays: null },
    })
    expect(validateTodoForm({ title: 'x', dueDate: '2000-01-01' })).toEqual({
      data: { title: 'x', memo: null, dueDate: '2000-01-01', isToday: false, recurrenceInterval: null, recurrenceUnit: null, recurrenceWeekdays: null },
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

describe('validateTodoForm isToday', () => {
  it('parses a checked box as true and a missing box as false', () => {
    expect(validateTodoForm({ title: 'x', dueDate: '', isToday: 'on' })).toEqual({
      data: { title: 'x', memo: null, dueDate: null, isToday: true, recurrenceInterval: null, recurrenceUnit: null, recurrenceWeekdays: null },
    })
    expect(validateTodoForm({ title: 'x', dueDate: '' })).toEqual({
      data: { title: 'x', memo: null, dueDate: null, isToday: false, recurrenceInterval: null, recurrenceUnit: null, recurrenceWeekdays: null },
    })
  })
})

describe('validateTodoForm recurrenceWeekdays', () => {
  it('accepts weekly recurrence with matching weekdays', () => {
    const result = validateTodoForm({
      title: 'x',
      dueDate: '2026-12-14',
      recurrenceInterval: '1',
      recurrenceUnit: 'week',
      recurrenceWeekdays: ['1', '3'],
    })
    expect('data' in result && result.data.recurrenceWeekdays).toEqual([1, 3])
  })

  it('rejects weekly recurrence without weekdays', () => {
    const result = validateTodoForm({
      title: 'x',
      dueDate: '2026-12-14',
      recurrenceInterval: '1',
      recurrenceUnit: 'week',
      recurrenceWeekdays: null,
    })
    expect('error' in result && result.error).toContain('繰り返し曜日を選択してください')
  })

  it('rejects weekdays when unit is not week', () => {
    const result = validateTodoForm({
      title: 'x',
      dueDate: '2026-12-10',
      recurrenceInterval: '1',
      recurrenceUnit: 'day',
      recurrenceWeekdays: ['1'],
    })
    expect('error' in result && result.error).toContain('繰り返し曜日は週のときのみ')
  })

  it('rejects a due date that does not match the weekdays', () => {
    const result = validateTodoForm({
      title: 'x',
      dueDate: '2026-12-15',
      recurrenceInterval: '1',
      recurrenceUnit: 'week',
      recurrenceWeekdays: ['1', '3'],
    })
    expect('error' in result && result.error).toContain('締め切り日は選択した曜日')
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

describe('validateTodoForm memo', () => {  it('accepts a missing or blank memo as none', () => {
    expect(validateTodoForm({ title: 'x' })).toEqual({
      data: { title: 'x', memo: null, dueDate: null, isToday: false, recurrenceInterval: null, recurrenceUnit: null, recurrenceWeekdays: null },
    })
    expect(validateTodoForm({ title: 'x', memo: '' })).toEqual({
      data: { title: 'x', memo: null, dueDate: null, isToday: false, recurrenceInterval: null, recurrenceUnit: null, recurrenceWeekdays: null },
    })
    expect(validateTodoForm({ title: 'x', memo: '   \n  ' })).toEqual({
      data: { title: 'x', memo: null, dueDate: null, isToday: false, recurrenceInterval: null, recurrenceUnit: null, recurrenceWeekdays: null },
    })
  })

  it('accepts multiline text and trims outer whitespace', () => {
    expect(validateTodoForm({ title: 'x', memo: '  one\ntwo\n  ' })).toEqual({
      data: { title: 'x', memo: 'one\ntwo', dueDate: null, isToday: false, recurrenceInterval: null, recurrenceUnit: null, recurrenceWeekdays: null },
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
  it('accepts empty recurrence as none', () => {
    expect(validateTodoForm({ title: 'x' })).toEqual({
      data: {
        title: 'x',
        memo: null,
        dueDate: null,
        isToday: false,
        recurrenceInterval: null,
        recurrenceUnit: null,
        recurrenceWeekdays: null,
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
        recurrenceWeekdays: null,
      },
    })
  })

  it('accepts a valid interval and unit pair', () => {
    expect(
      validateTodoForm({
        title: 'x',
        dueDate: '2026-12-10',
        recurrenceInterval: '1',
        recurrenceUnit: 'week',
        recurrenceWeekdays: ['4'],
      }),
    ).toEqual({
      data: {
        title: 'x',
        memo: null,
        dueDate: '2026-12-10',
        isToday: false,
        recurrenceInterval: 1,
        recurrenceUnit: 'week',
        recurrenceWeekdays: [4],
      },
    })
    expect(
      validateTodoForm({ title: 'x', dueDate: '2026-12-10', recurrenceInterval: '99', recurrenceUnit: 'year' }),
    ).toEqual({
      data: {
        title: 'x',
        memo: null,
        dueDate: '2026-12-10',
        isToday: false,
        recurrenceInterval: 99,
        recurrenceUnit: 'year',
        recurrenceWeekdays: null,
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
      const result = validateTodoForm({ title: 'x', dueDate: '2026-12-10', recurrenceInterval: interval, recurrenceUnit: 'week' })
      expect('error' in result && result.error).toContain('繰り返しの間隔は1から99の整数で入力してください')
    }
  })

  it('rejects an invalid unit', () => {
    const result = validateTodoForm({ title: 'x', dueDate: '2026-12-10', recurrenceInterval: '1', recurrenceUnit: 'hour' })
    expect('error' in result && result.error).toContain('繰り返しの単位')
  })

  it('rejects a recurrence without a due date', () => {
    const result = validateTodoForm({ title: 'x', recurrenceInterval: '1', recurrenceUnit: 'week' })
    expect('error' in result && result.error).toContain('繰り返しを設定するには締め切り日を入力してください')
    const withEmptyDue = validateTodoForm({ title: 'x', dueDate: '', recurrenceInterval: '1', recurrenceUnit: 'week' })
    expect('error' in withEmptyDue && withEmptyDue.error).toContain('繰り返しを設定するには締め切り日を入力してください')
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

describe('advanceDueDate', () => {
  it('advances days and weeks by calendar days', () => {
    expect(advanceDueDate('2026-12-10', 1, 'day')).toBe('2026-12-11')
    expect(advanceDueDate('2026-12-10', 3, 'day')).toBe('2026-12-13')
    expect(advanceDueDate('2026-12-10', 1, 'week')).toBe('2026-12-17')
    expect(advanceDueDate('2026-12-10', 2, 'week')).toBe('2026-12-24')
  })

  it('advances months and years on the calendar', () => {
    expect(advanceDueDate('2026-12-10', 1, 'month')).toBe('2027-01-10')
    expect(advanceDueDate('2026-12-10', 1, 'year')).toBe('2027-12-10')
  })

  it('clamps the month end', () => {
    expect(advanceDueDate('2026-01-31', 1, 'month')).toBe('2026-02-28')
    expect(advanceDueDate('2024-02-29', 1, 'year')).toBe('2025-02-28')
  })
})

describe('advanceWeeklyDueDate', () => {
  it('picks the next selected weekday in the same week', () => {
    expect(advanceWeeklyDueDate('2026-12-14', 1, [1, 3, 5])).toBe('2026-12-16')
    expect(advanceWeeklyDueDate('2026-12-16', 1, [1, 3, 5])).toBe('2026-12-18')
  })

  it('wraps to next week when no weekdays remain', () => {
    expect(advanceWeeklyDueDate('2026-12-18', 1, [1, 3, 5])).toBe('2026-12-21')
  })

  it('skips to every Nth week from the anchor week', () => {
    expect(advanceWeeklyDueDate('2026-12-16', 2, [1, 3])).toBe('2026-12-28')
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
