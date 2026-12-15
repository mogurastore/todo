import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import { drizzle } from 'drizzle-orm/d1'
import { eq } from 'drizzle-orm'
import * as schema from '../auth-schema'
import app from './index'
import { TEST_SECRET } from './test/env'
import { createTestSession } from './test/session'
import { ensureDefaultList } from './lib/lists'
import { createTodo, todayDateString, updateTodo, yesterdayDateString } from './lib/todos'

async function createUserSession(name: string) {
  const email = `${name.replace(/[^a-zA-Z0-9]/g, '')}-${crypto.randomUUID()}@example.com`
  const cookie = await createTestSession(env.DB, TEST_SECRET, { name, email })
  return { cookie, email }
}

function formBody(params: Record<string, string>) {
  return new URLSearchParams(params).toString()
}

async function createTodoTitle(cookie: string, title: string) {
  const created = await app.request('/todos', {
    method: 'POST',
    headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formBody({ title, returnTo: '/all' }),
  })
  expect(created.status).toBe(302)
}

async function todoIdByTitle(cookie: string, title: string): Promise<number> {
  const page = await app.request('/all', { headers: { cookie } })
  const text = await page.text()
  const ids = [...text.matchAll(/\/todos\/(\d+)\/edit/g)].map((m) => Number(m[1]))
  const orm = drizzle(env.DB, { schema })
  for (const id of ids) {
    const [row] = await orm.select().from(schema.todo).where(eq(schema.todo.id, id)).limit(1)
    if (row?.title === title) {
      return id
    }
  }
  throw new Error(`todo not found: ${title}`)
}

async function setFocusDate(email: string, todoId: number, focusDate: string | null) {
  const orm = drizzle(env.DB, { schema })
  const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
  const list = await ensureDefaultList(env.DB, user.id)
  const [existing] = await orm.select().from(schema.todo).where(eq(schema.todo.id, todoId)).limit(1)
  await updateTodo(env.DB, todoId, list.userId, {
    title: existing.title,
    memo: existing.memo,
    dueDate: existing.dueDate,
    focusDate,
    recurrenceInterval: existing.recurrenceInterval,
    recurrenceUnit: existing.recurrenceUnit,
    recurrenceWeekdays: existing.recurrenceWeekdays,
  })
}

describe('GET /plan (MPA)', () => {
  it('redirects to /login when unauthenticated', async () => {
    const res = await app.request('/plan')
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/login')
  })

  it('shows candidates grouped without completed and today todos', async () => {
    const { cookie, email } = await createUserSession('Plan Page User')
    const carryTitle = `carry ${crypto.randomUUID()}`
    const dueTitle = `due ${crypto.randomUUID()}`
    const recentTitle = `recent ${crypto.randomUUID()}`
    const todayTitle = `today ${crypto.randomUUID()}`
    const doneTitle = `done ${crypto.randomUUID()}`
    await createTodoTitle(cookie, carryTitle)
    await createTodoTitle(cookie, dueTitle)
    await createTodoTitle(cookie, recentTitle)
    await createTodoTitle(cookie, todayTitle)
    await createTodoTitle(cookie, doneTitle)

    await setFocusDate(email, await todoIdByTitle(cookie, carryTitle), yesterdayDateString(todayDateString(new Date())))
    const dueId = await todoIdByTitle(cookie, dueTitle)
    const markedDue = await app.request(`/todos/${dueId}/edit`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title: dueTitle, dueDate: '2030-01-01' }),
    })
    expect(markedDue.status).toBe(302)
    const todayId = await todoIdByTitle(cookie, todayTitle)
    const markedToday = await app.request(`/todos/${todayId}/edit`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title: todayTitle, isToday: 'on' }),
    })
    expect(markedToday.status).toBe(302)
    const doneId = await todoIdByTitle(cookie, doneTitle)
    const markedDone = await app.request(`/todos/${doneId}/toggle`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ returnTo: '/all' }),
    })
    expect(markedDone.status).toBe(200)

    const res = await app.request('/plan', { headers: { cookie } })
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toContain(carryTitle)
    expect(text).toContain(dueTitle)
    expect(text).toContain(recentTitle)
    expect(text).not.toContain(todayTitle)
    expect(text).not.toContain(doneTitle)
  })

  it('matches the todo list markup', async () => {
    const { cookie } = await createUserSession('Plan Markup User')
    const title = `markup ${crypto.randomUUID()}`
    await createTodoTitle(cookie, title)

    const text = await (await app.request('/plan', { headers: { cookie } })).text()
    expect(text).toContain('<h4>昨日のフォーカス</h4>')
    expect(text).toContain('todo-item todo-two-line todo-plan')
    expect(text).toContain('todo-plan-add')
  })

  it('shows plan link in header, not in menu', async () => {
    const { cookie } = await createUserSession('Plan Header User')
    const text = await (await app.request('/plan', { headers: { cookie } })).text()
    const headerStart = text.indexOf('<header')
    const headerEnd = text.indexOf('</header>')
    const detailsStart = text.indexOf('<details')
    const detailsEnd = text.indexOf('</details>')
    const planIndex = text.indexOf('href="/plan"')
    expect(planIndex).toBeGreaterThanOrEqual(headerStart)
    expect(planIndex).toBeLessThan(headerEnd)
    expect(text.slice(detailsStart, detailsEnd)).not.toContain('href="/plan"')
  })

  it('limits due-date candidates to five nearest', async () => {
    const { cookie } = await createUserSession('Plan Limit User')
    const titles = await Promise.all(
      [1, 2, 3, 4, 5, 6].map(async (n) => {
        const title = `limit due ${n} ${crypto.randomUUID()}`
        await createTodoTitle(cookie, title)
        const id = await todoIdByTitle(cookie, title)
        const marked = await app.request(`/todos/${id}/edit`, {
          method: 'POST',
          headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
          body: formBody({ title, dueDate: `2030-01-0${n}` }),
        })
        expect(marked.status).toBe(302)
        return title
      }),
    )

    const text = await (await app.request('/plan', { headers: { cookie } })).text()
    for (const title of titles.slice(0, 5)) {
      expect(text).toContain(title)
    }
    expect(text).not.toContain(titles[5])
  })

  it('shows todos from non-default lists', async () => {
    const { cookie, email } = await createUserSession('Plan Cross List User')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    const def = await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'second', isDefault: false })
      .returning()
    const defTitle = `def plan ${crypto.randomUUID()}`
    const secondTitle = `second plan ${crypto.randomUUID()}`
    await createTodo(env.DB, def.id, defTitle)
    await createTodo(env.DB, second.id, secondTitle)

    const text = await (await app.request('/plan', { headers: { cookie } })).text()
    expect(text).toContain(defTitle)
    expect(text).toContain(secondTitle)
  })
})

describe('POST /plan/:id (MPA)', () => {
  it('adds the todo to today and stays on plan', async () => {
    const { cookie } = await createUserSession('Plan Add User')
    const title = `plan target ${crypto.randomUUID()}`
    await createTodoTitle(cookie, title)
    const id = await todoIdByTitle(cookie, title)

    const res = await app.request(`/plan/${id}`, {
      method: 'POST',
      headers: { cookie },
    })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/plan')

    const focus = await app.request('/', { headers: { cookie } })
    expect(await focus.text()).toContain(title)

    const plan = await app.request('/plan', { headers: { cookie } })
    expect(await plan.text()).not.toContain(title)
  })

  it('returns 404 for a completed todo', async () => {
    const { cookie } = await createUserSession('Plan Done User')
    const title = `plan done ${crypto.randomUUID()}`
    await createTodoTitle(cookie, title)
    const id = await todoIdByTitle(cookie, title)
    const toggled = await app.request(`/todos/${id}/toggle`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ returnTo: '/all' }),
    })
    expect(toggled.status).toBe(200)

    const res = await app.request(`/plan/${id}`, {
      method: 'POST',
      headers: { cookie },
    })
    expect(res.status).toBe(404)
  })

  it('returns 404 for another users todo', async () => {
    const alice = await createUserSession('Plan Alice')
    const bob = await createUserSession('Plan Bob')
    const title = `alice plan ${crypto.randomUUID()}`
    await createTodoTitle(alice.cookie, title)
    const id = await todoIdByTitle(alice.cookie, title)

    const res = await app.request(`/plan/${id}`, {
      method: 'POST',
      headers: { cookie: bob.cookie },
    })
    expect(res.status).toBe(404)
  })

  it('preserves the memo when adding to today', async () => {
    const { cookie } = await createUserSession('Plan Memo User')
    const title = `plan memo ${crypto.randomUUID()}`
    await createTodoTitle(cookie, title)
    const id = await todoIdByTitle(cookie, title)
    const saved = await app.request(`/todos/${id}/edit`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title, memo: 'keep me' }),
    })
    expect(saved.status).toBe(302)

    const res = await app.request(`/plan/${id}`, {
      method: 'POST',
      headers: { cookie },
    })
    expect(res.status).toBe(302)

    const page = await app.request(`/todos/${id}/edit`, { headers: { cookie } })
    expect(await page.text()).toContain('keep me')
  })
})
