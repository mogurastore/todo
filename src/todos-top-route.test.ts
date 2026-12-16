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

async function createListId(cookie: string, name: string): Promise<number> {
  const res = await app.request('/lists', {
    method: 'POST',
    headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formBody({ name }),
  })
  expect(res.status).toBe(302)
  const location = res.headers.get('location')!
  return Number(location.split('/').pop())
}

async function todoIdsInList(cookie: string, listId: number): Promise<number[]> {
  const page = await app.request(`/lists/${listId}`, { headers: { cookie } })
  expect(page.status).toBe(200)
  return [...(await page.text()).matchAll(/\/todos\/(\d+)\/edit/g)].map((m) => Number(m[1]))
}

describe('Todoの一番上への並び替え', () => {
  let cookie: string
  let listId: number

  beforeAll(async () => {
    cookie = await createUserSession('Todo Top User')
    listId = await createListId(cookie, `top ${crypto.randomUUID()}`)
  })

  it('編集画面に一番上へボタンを表示する', async () => {
    await app.request('/todos', {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title: `top button ${crypto.randomUUID()}`, returnTo: `/lists/${listId}` }),
    })
    const ids = await todoIdsInList(cookie, listId)
    const res = await app.request(`/todos/${ids[0]}/edit`, { headers: { cookie } })
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toContain(`/todos/${ids[0]}/move-to-top`)
  })

  it('指定Todoを同一Listの先頭に並び替える', async () => {
    const targetList = await createListId(cookie, `top order ${crypto.randomUUID()}`)
    const firstTitle = `top first ${crypto.randomUUID()}`
    const secondTitle = `top second ${crypto.randomUUID()}`
    await app.request('/todos', {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title: firstTitle, returnTo: `/lists/${targetList}` }),
    })
    await app.request('/todos', {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title: secondTitle, returnTo: `/lists/${targetList}` }),
    })
    let ids = await todoIdsInList(cookie, targetList)
    expect(ids.length).toBeGreaterThanOrEqual(2)
    const olderId = ids[ids.length - 1]
    const res = await app.request(`/todos/${olderId}/move-to-top?returnTo=${encodeURIComponent(`/lists/${targetList}`)}`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ returnTo: `/lists/${targetList}` }),
    })
    expect(res.status).toBe(302)
    ids = await todoIdsInList(cookie, targetList)
    expect(ids[0]).toBe(olderId)
    const page = await app.request(`/lists/${targetList}`, { headers: { cookie } })
    const text = await page.text()
    expect(text.indexOf(firstTitle)).toBeLessThan(text.indexOf(secondTitle))
  })

  it('既に先頭なら順序を変えない', async () => {
    const targetList = await createListId(cookie, `top noop ${crypto.randomUUID()}`)
    await app.request('/todos', {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title: `top noop first ${crypto.randomUUID()}`, returnTo: `/lists/${targetList}` }),
    })
    await app.request('/todos', {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title: `top noop second ${crypto.randomUUID()}`, returnTo: `/lists/${targetList}` }),
    })
    const before = await todoIdsInList(cookie, targetList)
    const res = await app.request(`/todos/${before[0]}/move-to-top?returnTo=${encodeURIComponent(`/lists/${targetList}`)}`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ returnTo: `/lists/${targetList}` }),
    })
    expect(res.status).toBe(302)
    const after = await todoIdsInList(cookie, targetList)
    expect(after).toEqual(before)
  })

  it('アーカイブ中は400で並び替えない', async () => {
    const targetList = await createListId(cookie, `top archived ${crypto.randomUUID()}`)
    await app.request('/todos', {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title: `top archived ${crypto.randomUUID()}`, returnTo: `/lists/${targetList}` }),
    })
    const ids = await todoIdsInList(cookie, targetList)
    await app.request(`/lists/${targetList}/archive`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: '',
    })
    const res = await app.request(`/todos/${ids[0]}/move-to-top?returnTo=${encodeURIComponent(`/lists/${targetList}`)}`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ returnTo: `/lists/${targetList}` }),
    })
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('アーカイブ中のリストのTodoは並び替えできません')
  })

  it('他人のTodoは404で並び替えない', async () => {
    const alice = await createUserSession('Top Alice')
    const bob = await createUserSession('Top Bob')
    const aliceList = await createListId(alice, `alice top ${crypto.randomUUID()}`)
    await app.request('/todos', {
      method: 'POST',
      headers: { cookie: alice, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ title: `alice top todo ${crypto.randomUUID()}`, returnTo: `/lists/${aliceList}` }),
    })
    const ids = await todoIdsInList(alice, aliceList)
    const res = await app.request(`/todos/${ids[0]}/move-to-top`, {
      method: 'POST',
      headers: { cookie: bob, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: '',
    })
    expect(res.status).toBe(404)
  })
})
