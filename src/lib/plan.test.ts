import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import { drizzle } from 'drizzle-orm/d1'
import * as schema from '../../auth-schema'
import { ensureDefaultList } from './lists'
import { createTodo, setTodoDone, updateTodo } from './todos'
import type { Todo } from './todos'
import { groupPlanCandidates, listPlanCandidates } from './plan'

const TODAY = '2026-12-10'

function todo(overrides: Partial<Todo> & { id: number; title: string }): Todo {
  return {
    listId: 1,
    memo: null,
    dueDate: null,
    focusDate: null,
    recurrenceInterval: null,
    recurrenceUnit: null,
    recurrenceWeekdays: null,
    spawnedFromId: null,
    position: null,
    isDone: false,
    createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    ...overrides,
  }
}

describe('groupPlanCandidates', () => {
  it('routes yesterday focus to carryover', () => {
    const todos = [todo({ id: 1, title: 'carry', focusDate: '2026-12-09' })]
    const groups = groupPlanCandidates(todos, TODAY)
    expect(groups.carryover.map((t) => t.title)).toEqual(['carry'])
    expect(groups.byDueDate).toEqual([])
    expect(groups.recent).toEqual([])
  })

  it('sorts candidates with due dates by due date', () => {
    const todos = [
      todo({ id: 1, title: 'late', dueDate: '2026-12-20' }),
      todo({ id: 2, title: 'early', dueDate: '2026-12-11' }),
    ]
    const groups = groupPlanCandidates(todos, TODAY)
    expect(groups.byDueDate.map((t) => t.title)).toEqual(['early', 'late'])
    expect(groups.carryover).toEqual([])
    expect(groups.recent).toEqual([])
  })

  it('sorts candidates without due dates newest first', () => {
    const todos = [todo({ id: 1, title: 'old' }), todo({ id: 3, title: 'new' }), todo({ id: 2, title: 'mid' })]
    const groups = groupPlanCandidates(todos, TODAY)
    expect(groups.recent.map((t) => t.title)).toEqual(['new', 'mid', 'old'])
    expect(groups.carryover).toEqual([])
    expect(groups.byDueDate).toEqual([])
  })

  it('prefers carryover without duplicates', () => {
    const todos = [
      todo({ id: 1, title: 'carry-with-due', focusDate: '2026-12-09', dueDate: '2026-12-11' }),
      todo({ id: 2, title: 'due-only', dueDate: '2026-12-11' }),
      todo({ id: 3, title: 'recent-only' }),
    ]
    const groups = groupPlanCandidates(todos, TODAY)
    expect(groups.carryover.map((t) => t.title)).toEqual(['carry-with-due'])
    expect(groups.byDueDate.map((t) => t.title)).toEqual(['due-only'])
    expect(groups.recent.map((t) => t.title)).toEqual(['recent-only'])
  })

  it('excludes focus older than yesterday from carryover', () => {
    const todos = [
      todo({ id: 1, title: 'two-days-ago', focusDate: '2026-12-08' }),
      todo({ id: 2, title: 'two-days-ago-with-due', focusDate: '2026-12-08', dueDate: '2026-12-11' }),
    ]
    const groups = groupPlanCandidates(todos, TODAY)
    expect(groups.carryover).toEqual([])
    expect(groups.byDueDate.map((t) => t.title)).toEqual(['two-days-ago-with-due'])
    expect(groups.recent.map((t) => t.title)).toEqual(['two-days-ago'])
  })

  it('limits due-date candidates to five nearest', () => {
    const todos = [1, 2, 3, 4, 5, 6, 7].map((n) =>
      todo({ id: n, title: `due-${n}`, dueDate: `2026-12-${String(10 + n).padStart(2, '0')}` }),
    )
    const groups = groupPlanCandidates(todos, TODAY)
    expect(groups.byDueDate.map((t) => t.title)).toEqual(['due-1', 'due-2', 'due-3', 'due-4', 'due-5'])
  })
})

async function createListWithUser() {
  const orm = drizzle(env.DB, { schema })
  const now = new Date()
  const [user] = await orm
    .insert(schema.user)
    .values({
      name: 'Plan User',
      email: `plan-${crypto.randomUUID()}@example.com`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: schema.user.id })
  return ensureDefaultList(env.DB, user.id)
}

describe('listPlanCandidates', () => {
  it('returns only undone todos not scheduled for today', async () => {
    const list = await createListWithUser()
    const today = '2026-12-10'
    const carry = await createTodo(env.DB, list.id, `carry ${crypto.randomUUID()}`)
    await updateTodo(env.DB, carry.id, list.userId, {
      title: carry.title,
      memo: null,
      dueDate: null,
      focusDate: '2026-12-09',
      recurrenceInterval: null,
      recurrenceUnit: null,
      recurrenceWeekdays: null,
    })
    const todayTodo = await createTodo(env.DB, list.id, `today ${crypto.randomUUID()}`)
    await updateTodo(env.DB, todayTodo.id, list.userId, {
      title: todayTodo.title,
      memo: null,
      dueDate: null,
      focusDate: today,
      recurrenceInterval: null,
      recurrenceUnit: null,
      recurrenceWeekdays: null,
    })
    const done = await createTodo(env.DB, list.id, `done ${crypto.randomUUID()}`)
    await setTodoDone(env.DB, done.id, list.userId, true)
    const plain = await createTodo(env.DB, list.id, `plain ${crypto.randomUUID()}`)

    const candidates = await listPlanCandidates(env.DB, list.userId, today)
    const titles = candidates.map((todo) => todo.title)
    expect(titles).toContain(carry.title)
    expect(titles).toContain(plain.title)
    expect(titles).not.toContain(todayTodo.title)
    expect(titles).not.toContain(done.title)
  })

  it('returns todos from all lists of the user', async () => {
    const list = await createListWithUser()
    const orm = drizzle(env.DB, { schema })
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: list.userId, name: `second ${crypto.randomUUID()}`, isDefault: false })
      .returning()
    const today = '2026-12-10'
    const firstTodo = await createTodo(env.DB, list.id, `first ${crypto.randomUUID()}`)
    const secondTodo = await createTodo(env.DB, second.id, `second ${crypto.randomUUID()}`)

    const candidates = await listPlanCandidates(env.DB, list.userId, today)
    const titles = candidates.map((todo) => todo.title)
    expect(titles).toContain(firstTodo.title)
    expect(titles).toContain(secondTodo.title)
  })
})
