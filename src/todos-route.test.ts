import { beforeAll, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import { drizzle } from 'drizzle-orm/d1'
import { eq } from 'drizzle-orm'
import * as schema from '../auth-schema'
import app from './index'
import { TEST_SECRET } from './test/env'
import { createTestSession } from './test/session'
import { createTodo } from './lib/todos'
import { ensureDefaultList } from './lib/lists'

async function createUserSession(name: string) {
  const cookie = await createTestSession(env.DB, TEST_SECRET, {
    name,
    email: `${name.replace(/[^a-zA-Z0-9]/g, '')}-${crypto.randomUUID()}@example.com`,
  })
  return cookie
}

function formBody(params: Record<string, string>) {
  return new URLSearchParams(params).toString()
}

describe('GET / and GET /all (MPA)', () => {
  async function createTodoAndId(cookie: string, title: string, returnTo: '/' | '/all' = '/all'): Promise<number> {
    const created = await app.request('/todos', {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title, returnTo }),
    })
    expect(created.status).toBe(302)

    const page = await app.request('/all', { headers: { cookie } })
    const text = await page.text()
    const matches = [...text.matchAll(/\/todos\/(\d+)\/edit/g)]
    expect(matches.length).toBeGreaterThan(0)
    const ids = matches.map((m) => Number(m[1]))
    return Math.max(...ids)
  }

  it('shows only today todos on / and all todos on /all', async () => {
    const cookie = await createUserSession('Today Filter User')
    const todayTitle = `today todo ${crypto.randomUUID()}`
    const otherTitle = `other todo ${crypto.randomUUID()}`
    const todayId = await createTodoAndId(cookie, todayTitle)
    const marked = await app.request(`/todos/${todayId}/edit?returnTo=%2Fall`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title: todayTitle, isToday: 'on' }),
    })
    expect(marked.status).toBe(302)
    await createTodoAndId(cookie, otherTitle)

    const focused = await app.request('/', { headers: { cookie } })
    expect(focused.status).toBe(200)
    const focusedText = await focused.text()
    expect(focusedText).toContain(todayTitle)
    expect(focusedText).not.toContain(otherTitle)

    const all = await app.request('/all', { headers: { cookie } })
    const allText = await all.text()
    expect(allText).toContain(todayTitle)
    expect(allText).toContain(otherTitle)
  })

  it('returns 404 for legacy /focus', async () => {
    const cookie = await createUserSession('Focus Gone User')
    const res = await app.request('/focus', { headers: { cookie } })
    expect(res.status).toBe(404)
  })

  it('shows plan link in header and focus and all links in menu on both views', async () => {
    const cookie = await createUserSession('Today Filter Link User')
    for (const path of ['/', '/all'] as const) {
      const text = await (await app.request(path, { headers: { cookie } })).text()
      const headerStart = text.indexOf('<header')
      const headerEnd = text.indexOf('</header>')
      const detailsStart = text.indexOf('<details')
      const detailsEnd = text.indexOf('</details>')
      const planIndex = text.indexOf('href="/plan"')
      expect(headerStart).toBeGreaterThanOrEqual(0)
      expect(headerEnd).toBeGreaterThan(headerStart)
      expect(detailsStart).toBeGreaterThanOrEqual(0)
      expect(detailsEnd).toBeGreaterThan(detailsStart)
      expect(planIndex).toBeGreaterThanOrEqual(0)
      expect(text).toContain('予定を組む')
      expect(planIndex).toBeGreaterThanOrEqual(headerStart)
      expect(planIndex).toBeLessThan(headerEnd)
      expect(planIndex).toBeLessThan(detailsStart)
      const menuHtml = text.slice(detailsStart, detailsEnd)
      expect(menuHtml).not.toContain('href="/plan"')
      expect(menuHtml).toContain('href="/"')
      expect(menuHtml).toContain('今日の予定のみ')
      expect(menuHtml).toContain('href="/all"')
      expect(menuHtml).not.toContain('href="/focus"')
    }

    const focusedText = await (await app.request('/', { headers: { cookie } })).text()
    expect(focusedText).not.toContain('/?today=1')
  })

  it('shows a details nav above the todo form in order: focus, all without plan', async () => {
    const cookie = await createUserSession('Details Nav User')
    for (const path of ['/', '/all']) {
      const text = await (await app.request(path, { headers: { cookie } })).text()
      const headerStart = text.indexOf('<header')
      const headerEnd = text.indexOf('</header>')
      expect(text).toContain('<details')
      expect(text).toContain('<summary>メニュー</summary>')
      expect(text).toContain('予定を組む')
      expect(text.indexOf('href="/plan"')).toBeGreaterThanOrEqual(headerStart)
      expect(text.indexOf('href="/plan"')).toBeLessThan(headerEnd)
      const detailsStart = text.indexOf('<details')
      const detailsEnd = text.indexOf('</details>')
      const menuHtml = text.slice(detailsStart, detailsEnd)
      expect(menuHtml).not.toContain('href="/plan"')
      const focusIndex = text.indexOf('href="/">今日の予定のみ')
      const allIndex = text.indexOf('href="/all">すべて')
      expect(focusIndex).toBeGreaterThanOrEqual(detailsStart)
      expect(focusIndex).toBeLessThan(detailsEnd)
      expect(allIndex).toBeGreaterThanOrEqual(detailsStart)
      expect(allIndex).toBeLessThan(detailsEnd)
      expect(text).toContain('今日の予定のみ')
      expect(text).toContain('>すべて</a>')
      expect(focusIndex).toBeLessThan(allIndex)
      expect(text.indexOf('<details')).toBeLessThan(text.indexOf('action="/todos"'))
    }
  })

  it('ignores legacy query', async () => {
    const cookie = await createUserSession('Today Filter Legacy User')
    const res = await app.request('/?today=1', { headers: { cookie } })
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toContain('href="/all"')
  })
})

describe('GET / todo form and list (MPA)', () => {
  let cookie: string

  beforeAll(async () => {
    cookie = await createUserSession('Todo Form User')
  })

  it('shows a todo form that posts to /todos', async () => {
    const res = await app.request('/', { headers: { cookie } })
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toContain('<form')
    expect(text).toContain('action="/todos"')
    expect(text).toContain('name="title"')
    expect(text).toContain('name="returnTo" value="/"')
  })

  it('shows a todo form with returnTo /all on /all', async () => {
    const res = await app.request('/all', { headers: { cookie } })
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toContain('name="returnTo" value="/all"')
  })

  it('shows an empty message when there are no todos', async () => {
    const res = await app.request('/all', { headers: { cookie } })
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toContain('まだTodoがありません')
  })
})

describe('POST /todos (MPA)', () => {
  let cookie: string

  beforeAll(async () => {
    cookie = await createUserSession('Todo Create User')
  })

  it('redirects to /login when unauthenticated', async () => {
    const res = await app.request('/todos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title: 'buy milk' }),
    })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/login')
  })

  it('creates a focus todo from / and shows it on GET /', async () => {
    const title = `buy milk ${crypto.randomUUID()}`
    const created = await app.request('/todos', {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title, returnTo: '/' }),
    })
    expect(created.status).toBe(302)
    expect(created.headers.get('location')).toBe('/')

    const res = await app.request('/', { headers: { cookie } })
    expect(res.status).toBe(200)
    expect(await res.text()).toContain(title)
  })

  it('creates a non-focus todo from /all and shows it on GET /all but not GET /', async () => {
    const title = `all milk ${crypto.randomUUID()}`
    const created = await app.request('/todos', {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title, returnTo: '/all' }),
    })
    expect(created.status).toBe(302)
    expect(created.headers.get('location')).toBe('/all')

    const all = await app.request('/all', { headers: { cookie } })
    expect(await all.text()).toContain(title)

    const focused = await app.request('/', { headers: { cookie } })
    expect(await focused.text()).not.toContain(title)
  })

  it('trims the title before saving', async () => {
    const raw = `  trimmed ${crypto.randomUUID()}  `
    const trimmed = raw.trim()
    const created = await app.request('/todos', {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title: raw, returnTo: '/all' }),
    })
    expect(created.status).toBe(302)
    const res = await app.request('/all', { headers: { cookie } })
    expect(await res.text()).toContain(trimmed)
  })

  it('escapes HTML in titles on GET /all', async () => {
    const evil = `<script>alert(${crypto.randomUUID()})</script>`
    const created = await app.request('/todos', {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title: evil, returnTo: '/all' }),
    })
    expect(created.status).toBe(302)
    const res = await app.request('/all', { headers: { cookie } })
    const text = await res.text()
    expect(text).not.toContain(evil)
    expect(text).toContain('&lt;script&gt;')
  })

  it('rejects an empty title without creating', async () => {
    const beforeRes = await app.request('/all', { headers: { cookie } })
    const before = await beforeRes.text()
    const beforeCount = (before.match(/<li>/g) ?? []).length

    const res = await app.request('/todos', {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title: '   ', returnTo: '/all' }),
    })
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('タイトルを入力してください')

    const afterRes = await app.request('/all', { headers: { cookie } })
    const after = await afterRes.text()
    expect((after.match(/<li>/g) ?? []).length).toBe(beforeCount)
  })

  it('rejects a title longer than 200 characters', async () => {
    const res = await app.request('/todos', {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title: 'a'.repeat(201), returnTo: '/all' }),
    })
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('200文字以内')
  })

  it('does not show other users todos', async () => {
    const alice = await createUserSession('Alice')
    const bob = await createUserSession('Bob')
    const title = `alice secret ${crypto.randomUUID()}`
    const created = await app.request('/todos', {
      method: 'POST',
      headers: { cookie: alice, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title, returnTo: '/all' }),
    })
    expect(created.status).toBe(302)

    const bobPage = await app.request('/all', { headers: { cookie: bob } })
    expect(await bobPage.text()).not.toContain(title)

    const alicePage = await app.request('/all', { headers: { cookie: alice } })
    expect(await alicePage.text()).toContain(title)
  })

  it('shows todos from non-default lists on /all', async () => {
    const email = `cross-${crypto.randomUUID()}@example.com`
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: 'Cross List User',
      email,
    })
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(eq(schema.user.email, email))
      .limit(1)
    const def = await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'second', isDefault: false, position: 'a1' })
      .returning()
    const title = `second list todo ${crypto.randomUUID()}`
    await createTodo(env.DB, second.id, title)
    const page = await app.request('/all', { headers: { cookie } })
    expect(await page.text()).toContain(title)
    const defTodos = await orm
      .select()
      .from(schema.todo)
      .where(eq(schema.todo.listId, def.id))
    expect(defTodos.length).toBeGreaterThanOrEqual(0)
  })
})

describe('GET /all subtask counts', () => {
  it('shows done/total for todos with subtasks and hides it when none', async () => {
    const email = `counts-${crypto.randomUUID()}@example.com`
    const cookie = await createTestSession(env.DB, TEST_SECRET, { name: 'Counts User', email })
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.email, email)).limit(1)
    const def = await ensureDefaultList(env.DB, user.id)
    const withTitle = `with subs ${crypto.randomUUID()}`
    const withoutTitle = `without subs ${crypto.randomUUID()}`
    const withTodo = await createTodo(env.DB, def.id, withTitle)
    await createTodo(env.DB, def.id, withoutTitle)
    const { createSubtask, setSubtaskDone } = await import('./lib/subtasks')
    await createSubtask(env.DB, withTodo.id, user.id, 'child1')
    const doneChild = await createSubtask(env.DB, withTodo.id, user.id, 'child2')
    await setSubtaskDone(env.DB, doneChild.id, user.id, true)

    const res = await app.request('/all', { headers: { cookie } })
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toContain(withTitle)
    expect(text).not.toContain('サブタスク')
    expect(text).toContain('1/2')
    const withoutIndex = text.indexOf(withoutTitle)
    expect(withoutIndex).toBeGreaterThanOrEqual(0)
    const slice = text.slice(withoutIndex, withoutIndex + 800)
    expect(slice).not.toMatch(/\d+\/\d+/)
  })
})
