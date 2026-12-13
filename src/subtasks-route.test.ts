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

describe('subtasks in single edit form (MPA)', () => {
  let cookie: string

  beforeAll(async () => {
    cookie = await createUserSession('Subtask SingleForm User')
  })

  it('shows subtask rows inside the todo edit form', async () => {
    const id = await createTodoId(cookie, `singleform section ${crypto.randomUUID()}`)
    const res = await app.request(`/todos/${id}/edit`, { headers: { cookie } })
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toContain('サブタスク')
    expect(text).toContain(`action="/todos/${id}/edit`)
    expect(text).toContain('name="newSubtaskTitle"')
  })

  it('creates subtasks together with the todo save', async () => {
    const id = await createTodoId(cookie, `singleform create ${crypto.randomUUID()}`)
    const params = new URLSearchParams()
    params.append('title', 'parent title')
    params.append('newSubtaskTitle', `child A ${crypto.randomUUID()}`)
    params.append('newSubtaskTitle', `child B ${crypto.randomUUID()}`)
    const saved = await app.request(`/todos/${id}/edit`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    })
    expect(saved.status).toBe(302)
    const page = await app.request(`/todos/${id}/edit`, { headers: { cookie } })
    const text = await page.text()
    expect(text).toContain('child A')
    expect(text).toContain('child B')
    expect(text.indexOf('child A')).toBeLessThan(text.indexOf('child B'))
  })

  it('renames, toggles and deletes subtasks in one save', async () => {
    const id = await createTodoId(cookie, `singleform mixed ${crypto.randomUUID()}`)
    const keepTitle = `keep ${crypto.randomUUID()}`
    const removeTitle = `remove ${crypto.randomUUID()}`
    const setup = new URLSearchParams()
    setup.append('title', 'parent')
    setup.append('newSubtaskTitle', keepTitle)
    setup.append('newSubtaskTitle', removeTitle)
    await app.request(`/todos/${id}/edit`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: setup.toString(),
    })
    const page = await app.request(`/todos/${id}/edit`, { headers: { cookie } })
    const text = await page.text()
    const ids = [...text.matchAll(/name="subtaskId" value="(\d+)"/g)].map((m) => m[1])
    expect(ids.length).toBe(2)

    const renamed = `renamed ${crypto.randomUUID()}`
    const save = new URLSearchParams()
    save.append('title', 'parent')
    for (const subId of ids) {
      save.append('subtaskId', subId)
    }
    save.append(`subtaskTitle_${ids[0]}`, renamed)
    save.append(`subtaskDone_${ids[0]}`, 'on')
    save.append(`subtaskTitle_${ids[1]}`, removeTitle)
    save.append(`subtaskDelete_${ids[1]}`, 'on')
    const res = await app.request(`/todos/${id}/edit`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: save.toString(),
    })
    expect(res.status).toBe(302)

    const after = await app.request(`/todos/${id}/edit`, { headers: { cookie } })
    const afterText = await after.text()
    expect(afterText).toContain(renamed)
    expect(afterText).not.toContain(removeTitle)
  })

  it('rejects an invalid subtask title without saving anything', async () => {
    const id = await createTodoId(cookie, `singleform invalid ${crypto.randomUUID()}`)
    const params = new URLSearchParams()
    params.append('title', 'parent')
    params.append('newSubtaskTitle', 'a'.repeat(201))
    const res = await app.request(`/todos/${id}/edit`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    })
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('200文字以内')
    const after = await app.request(`/todos/${id}/edit`, { headers: { cookie } })
    expect(await after.text()).not.toContain('a'.repeat(10))
  })

  it('preserves todo inputs when only subtasks are invalid', async () => {
    const id = await createTodoId(cookie, `preserve todo ${crypto.randomUUID()}`)
    const changedTitle = `changed parent ${crypto.randomUUID()}`
    const params = new URLSearchParams()
    params.append('title', changedTitle)
    params.append('newSubtaskTitle', 'a'.repeat(201))
    const res = await app.request(`/todos/${id}/edit`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    })
    expect(res.status).toBe(400)
    const text = await res.text()
    expect(text).toContain(changedTitle)
    expect(text).toContain('200文字以内')
    const after = await app.request(`/todos/${id}/edit`, { headers: { cookie } })
    expect(await after.text()).not.toContain(changedTitle)
  })

  it('preserves existing subtask edits when new rows are invalid', async () => {
    const id = await createTodoId(cookie, `preserve rows ${crypto.randomUUID()}`)
    const setup = new URLSearchParams()
    setup.append('title', 'parent')
    setup.append('newSubtaskTitle', `original ${crypto.randomUUID()}`)
    await app.request(`/todos/${id}/edit`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: setup.toString(),
    })
    const page = await app.request(`/todos/${id}/edit`, { headers: { cookie } })
    const match = (await page.text()).match(/name="subtaskId" value="(\d+)"/)
    expect(match).not.toBeNull()

    const renamed = `renamed ${crypto.randomUUID()}`
    const save = new URLSearchParams()
    save.append('title', 'parent')
    save.append('subtaskId', match![1])
    save.append(`subtaskTitle_${match![1]}`, renamed)
    save.append('newSubtaskTitle', 'a'.repeat(201))
    const res = await app.request(`/todos/${id}/edit`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: save.toString(),
    })
    expect(res.status).toBe(400)
    expect(await res.text()).toContain(renamed)
  })

  it('gives the dynamically added row the same list style', async () => {
    const id = await createTodoId(cookie, `template style ${crypto.randomUUID()}`)
    const res = await app.request(`/todos/${id}/edit`, { headers: { cookie } })
    const text = await res.text()
    const template = text.match(/<template[^>]*data-subtask-template[^>]*>([\s\S]*?)<\/template>/)
    expect(template).not.toBeNull()
    expect(template![1]).toContain('class="todo-item"')
    expect(template![1]).toContain('name="newSubtaskTitle"')
  })

  it('rejects another users subtask id without saving', async () => {
    const alice = await createUserSession('SingleForm Alice')
    const bob = await createUserSession('SingleForm Bob')
    const aliceId = await createTodoId(alice, `alice parent ${crypto.randomUUID()}`)
    const setup = new URLSearchParams()
    setup.append('title', 'alice parent')
    setup.append('newSubtaskTitle', `alice child ${crypto.randomUUID()}`)
    await app.request(`/todos/${aliceId}/edit`, {
      method: 'POST',
      headers: { cookie: alice, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: setup.toString(),
    })
    const alicePage = await app.request(`/todos/${aliceId}/edit`, { headers: { cookie: alice } })
    const match = (await alicePage.text()).match(/name="subtaskId" value="(\d+)"/)
    expect(match).not.toBeNull()

    const bobId = await createTodoId(bob, `bob parent ${crypto.randomUUID()}`)
    const attack = new URLSearchParams()
    attack.append('title', 'bob parent')
    attack.append('subtaskId', match![1])
    attack.append(`subtaskTitle_${match![1]}`, 'hacked')
    const res = await app.request(`/todos/${bobId}/edit`, {
      method: 'POST',
      headers: { cookie: bob, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: attack.toString(),
    })
    expect(res.status).toBe(400)

    const after = await app.request(`/todos/${aliceId}/edit`, { headers: { cookie: alice } })
    expect(await after.text()).not.toContain('hacked')
  })
})
