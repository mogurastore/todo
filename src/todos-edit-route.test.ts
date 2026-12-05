import { beforeAll, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import app from './index'
import { TEST_SECRET } from './test/env'
import { createTestSession } from './test/session'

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

async function createTodoId(cookie: string, title: string): Promise<number> {
  const created = await app.request('/todos', {
    method: 'POST',
    headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formBody({ title }),
  })
  expect(created.status).toBe(302)

  const page = await app.request('/', { headers: { cookie } })
  const text = await page.text()
  const match = text.match(/\/todos\/(\d+)\/edit/)
  expect(match).not.toBeNull()
  return Number(match![1])
}

describe('GET /todos/:id/edit (MPA)', () => {
  let cookie: string

  beforeAll(async () => {
    cookie = await createUserSession('Todo Edit User')
  })

  it('redirects to /login when unauthenticated', async () => {
    const res = await app.request('/todos/1/edit')
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/login')
  })

  it('shows an edit form with the current title', async () => {
    const title = `edit me ${crypto.randomUUID()}`
    const id = await createTodoId(cookie, title)
    const res = await app.request(`/todos/${id}/edit`, { headers: { cookie } })
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toContain('<form')
    expect(text).toContain(`action="/todos/${id}/edit"`)
    expect(text).toContain('name="title"')
    expect(text).toContain(title)
  })

  it('returns 404 for another users todo', async () => {
    const alice = await createUserSession('Edit Alice')
    const bob = await createUserSession('Edit Bob')
    const title = `alice edit secret ${crypto.randomUUID()}`
    const id = await createTodoId(alice, title)
    const res = await app.request(`/todos/${id}/edit`, { headers: { cookie: bob } })
    expect(res.status).toBe(404)
  })

  it('returns 404 for a missing todo', async () => {
    const res = await app.request('/todos/999999/edit', { headers: { cookie } })
    expect(res.status).toBe(404)
  })
})

describe('POST /todos/:id/edit (MPA)', () => {
  let cookie: string

  beforeAll(async () => {
    cookie = await createUserSession('Todo Update User')
  })

  it('redirects to /login when unauthenticated', async () => {
    const res = await app.request('/todos/1/edit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title: 'new title' }),
    })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/login')
  })

  it('updates the title and redirects to /', async () => {
    const id = await createTodoId(cookie, `before ${crypto.randomUUID()}`)
    const after = `after ${crypto.randomUUID()}`
    const res = await app.request(`/todos/${id}/edit`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title: after }),
    })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/')

    const page = await app.request('/', { headers: { cookie } })
    expect(await page.text()).toContain(after)
  })

  it('rejects an empty title without updating', async () => {
    const title = `keep me ${crypto.randomUUID()}`
    const id = await createTodoId(cookie, title)
    const res = await app.request(`/todos/${id}/edit`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title: '   ' }),
    })
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('タイトルを入力してください')

    const page = await app.request('/', { headers: { cookie } })
    expect(await page.text()).toContain(title)
  })

  it('returns 404 for another users todo', async () => {
    const alice = await createUserSession('Update Alice')
    const bob = await createUserSession('Update Bob')
    const id = await createTodoId(alice, `alice update secret ${crypto.randomUUID()}`)
    const res = await app.request(`/todos/${id}/edit`, {
      method: 'POST',
      headers: { cookie: bob, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title: 'hacked' }),
    })
    expect(res.status).toBe(404)
  })
})

describe('GET / shows links to edit pages', () => {
  let cookie: string

  beforeAll(async () => {
    cookie = await createUserSession('Todo Edit Link User')
  })

  it('shows an edit link for each todo', async () => {
    const title = `link me ${crypto.randomUUID()}`
    const id = await createTodoId(cookie, title)
    const res = await app.request('/', { headers: { cookie } })
    const text = await res.text()
    expect(text).toContain(`/todos/${id}/edit`)
  })

  it('places the edit link at the right end of each todo', async () => {
    const title = `right end ${crypto.randomUUID()}`
    const id = await createTodoId(cookie, title)
    const res = await app.request('/', { headers: { cookie } })
    const text = await res.text()
    expect(text).toContain(`<a class="todo-edit" href="/todos/${id}/edit">編集</a>`)
  })
})
