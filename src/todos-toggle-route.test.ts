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
    body: formBody({ title, returnTo: '/all' }),
  })
  expect(created.status).toBe(302)

  const page = await app.request('/all', { headers: { cookie } })
  const text = await page.text()
  const matches = [...text.matchAll(/\/todos\/(\d+)\/edit/g)]
  expect(matches.length).toBeGreaterThan(0)
  const ids = matches.map((m) => Number(m[1]))
  return Math.max(...ids)
}

describe('POST /todos/:id/toggle (htmx)', () => {
  let cookie: string

  beforeAll(async () => {
    cookie = await createUserSession('Todo Toggle User')
  })

  it('redirects to /login when unauthenticated', async () => {
    const res = await app.request('/todos/1/toggle', { method: 'POST' })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/login')
  })

  it('marks a todo as done and back to not done', async () => {
    const title = `toggle ${crypto.randomUUID()}`
    const id = await createTodoId(cookie, title)

    const done = await app.request(`/todos/${id}/toggle`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ returnTo: '/all' }),
    })
    expect(done.status).toBe(200)
    const doneFragment = await done.text()
    expect(doneFragment).toContain('id="todo-lists"')
    expect(doneFragment).not.toContain('<html')
    expect(doneFragment).not.toContain('hx-select')
    expect(doneFragment).toContain(`hx-post="/todos/${id}/toggle"`)
    expect(doneFragment).toContain('type="checkbox"')
    expect(doneFragment).toContain('未完了に戻す')
    expect(doneFragment).toContain('checked')
    expect(doneFragment).toContain('returnTo')

    const donePage = await app.request('/all', { headers: { cookie } })
    const doneText = await donePage.text()
    expect(doneText).toContain(`hx-post="/todos/${id}/toggle"`)
    expect(doneText).toContain('未完了に戻す')
    expect(doneText).not.toContain('aria-pressed')
    expect(doneText).not.toContain('hx-select')

    const undone = await app.request(`/todos/${id}/toggle`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ returnTo: '/all' }),
    })
    expect(undone.status).toBe(200)

    const undonePage = await app.request('/all', { headers: { cookie } })
    const undoneText = await undonePage.text()
    expect(undoneText).toContain(`hx-post="/todos/${id}/toggle"`)
    expect(undoneText).toContain('完了にする')
  })

  it('returns 404 for another users todo without changing it', async () => {
    const alice = await createUserSession('Toggle Alice')
    const bob = await createUserSession('Toggle Bob')
    const title = `alice toggle secret ${crypto.randomUUID()}`
    const id = await createTodoId(alice, title)
    const res = await app.request(`/todos/${id}/toggle`, {
      method: 'POST',
      headers: { cookie: bob },
    })
    expect(res.status).toBe(404)

    const page = await app.request('/all', { headers: { cookie: alice } })
    const text = await page.text()
    expect(text).toContain(title)
    expect(text).toContain('完了にする')
  })

  it('returns 404 for a missing todo', async () => {
    const res = await app.request('/todos/999999/toggle', {
      method: 'POST',
      headers: { cookie },
    })
    expect(res.status).toBe(404)
  })

  it('returns 404 for an invalid id', async () => {
    const res = await app.request('/todos/not-a-number/toggle', {
      method: 'POST',
      headers: { cookie },
    })
    expect(res.status).toBe(404)
  })

  it('renders the /all list when returnTo is /all', async () => {
    const title = `toggle return ${crypto.randomUUID()}`
    const id = await createTodoId(cookie, title)

    const res = await app.request(`/todos/${id}/toggle`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ returnTo: '/all' }),
    })
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toContain('id="todo-lists"')
    expect(text).toContain(title)
  })

  it('falls back to / when returnTo is missing', async () => {
    const title = `toggle missing return ${crypto.randomUUID()}`
    const id = await createTodoId(cookie, title)

    const res = await app.request(`/todos/${id}/toggle`, {
      method: 'POST',
      headers: { cookie },
    })
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toContain('id="todo-lists"')
  })

  it('falls back to / for an invalid returnTo', async () => {
    const title = `toggle invalid return ${crypto.randomUUID()}`
    const id = await createTodoId(cookie, title)

    for (const returnTo of ['https://evil.example', '//evil', '/plan?x', '/focus', '/focus?x=1', '']) {
      const res = await app.request(`/todos/${id}/toggle`, {
        method: 'POST',
        headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formBody({ returnTo }),
      })
      expect(res.status).toBe(200)
      expect(await res.text()).toContain('id="todo-lists"')
      await app.request(`/todos/${id}/toggle`, {
        method: 'POST',
        headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formBody({ returnTo: '/all' }),
      })
    }
  })

  it('embeds returnTo in toggle forms on / and /all', async () => {
    const title = `toggle form ${crypto.randomUUID()}`
    const id = await createTodoId(cookie, title)
    const marked = await app.request(`/todos/${id}/edit?returnTo=%2Fall`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title, isToday: 'on' }),
    })
    expect(marked.status).toBe(302)

    const topText = await (await app.request('/', { headers: { cookie } })).text()
    expect(topText).toContain('name="returnTo" value="/"')

    const allText = await (await app.request('/all', { headers: { cookie } })).text()
    expect(allText).toContain('name="returnTo" value="/all"')

    const focusGone = await app.request('/focus', { headers: { cookie } })
    expect(focusGone.status).toBe(404)
  })

  it('spawns the next todo on check and keeps it on uncheck', async () => {
    const title = `recurrence toggle ${crypto.randomUUID()}`
    const id = await createTodoId(cookie, title)
    const saved = await app.request(`/todos/${id}/edit?returnTo=%2Fall`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title, dueDate: '2026-12-10', recurrenceInterval: '1', recurrenceUnit: 'day' }),
    })
    expect(saved.status).toBe(302)

    const checked = await app.request(`/todos/${id}/toggle`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ returnTo: '/all' }),
    })
    expect(checked.status).toBe(200)

    let page = await (await app.request('/all', { headers: { cookie } })).text()
    expect(page.split(`>${title}</span>`).length - 1).toBe(2)
    expect(page).toContain('2026-12-11')

    const unchecked = await app.request(`/todos/${id}/toggle`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ returnTo: '/all' }),
    })
    expect(unchecked.status).toBe(200)

    page = await (await app.request('/all', { headers: { cookie } })).text()
    expect(page.split(`>${title}</span>`).length - 1).toBe(2)
    expect(page).toContain('2026-12-11')
  })

  it('does not spawn a duplicate on re-check', async () => {
    const title = `recurrence recheck ${crypto.randomUUID()}`
    const id = await createTodoId(cookie, title)
    await app.request(`/todos/${id}/edit?returnTo=%2Fall`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title, dueDate: '2026-12-10', recurrenceInterval: '1', recurrenceUnit: 'day' }),
    })

    await app.request(`/todos/${id}/toggle`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ returnTo: '/all' }),
    })
    await app.request(`/todos/${id}/toggle`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ returnTo: '/all' }),
    })
    await app.request(`/todos/${id}/toggle`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ returnTo: '/all' }),
    })

    const page = await (await app.request('/all', { headers: { cookie } })).text()
    expect(page.split(`>${title}</span>`).length - 1).toBe(2)
  })
})
