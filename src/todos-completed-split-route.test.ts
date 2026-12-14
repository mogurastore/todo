import { describe, expect, it } from 'vitest'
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

function sectionFor(text: string, heading: string, otherHeading: string): string {
  const start = text.indexOf(heading)
  expect(start).not.toBe(-1)
  const other = text.indexOf(otherHeading)
  if (other === -1 || other < start) {
    return text.slice(start)
  }
  return text.slice(start, other)
}

describe('GET / completed split (MPA)', () => {
  it('shows active and completed todos in separate sections', async () => {
    const cookie = await createUserSession('Completed Split User')
    const activeTitle = `active ${crypto.randomUUID()}`
    const completedTitle = `completed ${crypto.randomUUID()}`
    await createTodoId(cookie, activeTitle)
    const completedId = await createTodoId(cookie, completedTitle)

    const toggled = await app.request(`/todos/${completedId}/toggle`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ returnTo: '/all' }),
    })
    expect(toggled.status).toBe(200)

    const res = await app.request('/all', { headers: { cookie } })
    expect(res.status).toBe(200)
    const text = await res.text()

    expect(text).toContain('未完了')
    expect(text).toContain('完了済み')

    const activeSection = sectionFor(text, '未完了', '完了済み')
    const completedSection = sectionFor(text, '完了済み', '未完了')
    expect(activeSection).toContain(activeTitle)
    expect(activeSection).not.toContain(completedTitle)
    expect(completedSection).toContain(completedTitle)
    expect(completedSection).not.toContain(activeTitle)
  })

  it('shows both sections on /', async () => {
    const cookie = await createUserSession('Completed Split Focus User')
    const activeTitle = `focus active ${crypto.randomUUID()}`
    const completedTitle = `focus completed ${crypto.randomUUID()}`
    const activeId = await createTodoId(cookie, activeTitle)
    const completedId = await createTodoId(cookie, completedTitle)

    for (const [id, title] of [
      [activeId, activeTitle],
      [completedId, completedTitle],
    ] as const) {
      const marked = await app.request(`/todos/${id}/edit?returnTo=%2Fall`, {
        method: 'POST',
        headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formBody({ title, isToday: 'on' }),
      })
      expect(marked.status).toBe(302)
    }
    const toggled = await app.request(`/todos/${completedId}/toggle`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ returnTo: '/' }),
    })
    expect(toggled.status).toBe(200)

    const res = await app.request('/', { headers: { cookie } })
    expect(res.status).toBe(200)
    const text = await res.text()

    const activeSection = sectionFor(text, '未完了', '完了済み')
    const completedSection = sectionFor(text, '完了済み', '未完了')
    expect(activeSection).toContain(activeTitle)
    expect(activeSection).not.toContain(completedTitle)
    expect(completedSection).toContain(completedTitle)
    expect(completedSection).not.toContain(activeTitle)
  })
})
