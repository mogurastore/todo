import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'

const doc = {
  client_id: 'https://client.tools-test/mcp-client.json',
  client_name: 'Tools Test Client',
  redirect_uris: ['https://client.tools-test/callback'],
  token_endpoint_auth_method: 'none',
  grant_types: ['authorization_code'],
  response_types: ['code'],
  scope: 'todo offline_access',
}

;(globalThis as unknown as { __TEST_CIMD_FETCH__?: unknown }).__TEST_CIMD_FETCH__ = async (
  input: RequestInfo | URL,
) => {
  const url = new URL(
    typeof input === 'string' ? input : input instanceof URL ? input.toString() : (input as Request).url,
  ).toString()
  if (url === 'https://client.tools-test/mcp-client.json') {
    return new Response(JSON.stringify(doc), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  throw new TypeError(`unexpected metadata fetch: ${url}`)
}

import app from './index'
import { TEST_SECRET } from './test/env'
import { createTestSession } from './test/session'

const CLIENT_ID = 'https://client.tools-test/mcp-client.json'
const REDIRECT_URI = 'https://client.tools-test/callback'
const RESOURCE = 'http://localhost/mcp'

async function makePkce() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  const verifier = btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const d = new Uint8Array(digest)
  let cs = ''
  for (const b of d) cs += String.fromCharCode(b)
  return { verifier, challenge: btoa(cs).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') }
}

async function getAccessToken(cookie: string): Promise<string> {
  const { verifier, challenge } = await makePkce()
  const authRes = await app.request(
    `/api/auth/oauth2/authorize?response_type=code&client_id=${encodeURIComponent(CLIENT_ID)}` +
      `&redirect_uri=${encodeURIComponent(REDIRECT_URI)}` +
      `&scope=${encodeURIComponent('todo offline_access')}` +
      `&state=${crypto.randomUUID()}` +
      `&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256` +
      `&resource=${encodeURIComponent(RESOURCE)}&prompt=consent`,
    { headers: { cookie } },
  )
  const consentUrl = authRes.headers.get('location')!
  const signedQuery = new URL(consentUrl, 'http://localhost').search.slice(1)
  const consentRes = await app.request('/api/auth/oauth2/consent', {
    method: 'POST',
    headers: { cookie, 'Content-Type': 'application/json', origin: 'http://localhost' },
    body: JSON.stringify({ accept: true, scope: 'todo offline_access', oauth_query: signedQuery }),
  })
  const code = new URL(((await consentRes.json()) as { url: string }).url).searchParams.get('code')!
  const tokenRes = await app.request('/api/auth/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT_URI,
      client_id: CLIENT_ID,
      code_verifier: verifier,
      resource: RESOURCE,
    }).toString(),
  })
  return ((await tokenRes.json()) as { access_token: string }).access_token
}

function mcpHeaders(token?: string, method?: string) {
  const h: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  }
  if (token) h.Authorization = `Bearer ${token}`
  if (method) {
    h['MCP-Protocol-Version'] = '2026-07-28'
    h['Mcp-Method'] = method
  }
  return h
}

function mcpEnvelope(params: unknown) {
  return {
    ...(typeof params === 'object' && params !== null ? params : {}),
    _meta: {
      'io.modelcontextprotocol/protocolVersion': '2026-07-28',
      'io.modelcontextprotocol/clientCapabilities': {},
    },
  }
}

async function mcpCall(token: string | undefined, method: string, params: unknown, extraHeaders: Record<string, string> = {}) {
  return app.request('/mcp', {
    method: 'POST',
    headers: { ...mcpHeaders(token, method), ...extraHeaders },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: mcpEnvelope(params) }),
  })
}

async function mcpTool<T>(token: string, name: string, args: unknown): Promise<T> {
  const res = await mcpCall(token, 'tools/call', { name, arguments: args }, { 'Mcp-Name': name })
  expect(res.status).toBe(200)
  const body = (await res.json()) as {
    result?: { content?: Array<{ type: string; text: string }>; structuredContent?: T; isError?: boolean }
    error?: unknown
  }
  if (body.error) throw new Error(`tools/call failed: ${JSON.stringify(body.error)}`)
  const text = body.result?.content?.[0]?.text ?? ''
  if (body.result?.isError) {
    try {
      return JSON.parse(text) as T
    } catch {
      return { error: text } as T
    }
  }
  try {
    return JSON.parse(text) as T
  } catch {
    throw new Error(`tools/call non-JSON: ${text.slice(0, 500)}`)
  }
}

describe('MCP todo tools', () => {
  it('returns 401 for unauthenticated tool calls', async () => {
    const res = await mcpCall(undefined, 'tools/call', {
      name: 'todo-list',
      arguments: {},
    })
    expect(res.status).toBe(401)
  })

  it('lists six todo operations', async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: 'Tools List',
      email: `tools-list-${crypto.randomUUID()}@example.com`,
    })
    const token = await getAccessToken(cookie)
    const res = await mcpCall(token, 'tools/list', {})
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      result?: { tools?: Array<{ name: string }> }
    }
    const names = body.result?.tools?.map((t) => t.name) ?? []
    for (const name of ['todo-list', 'todo-get', 'todo-create', 'todo-update', 'todo-set-done', 'todo-delete']) {
      expect(names).toContain(name)
    }
  })

  it('creates, gets, updates, toggles, and deletes with an authorized key', async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: 'Tools CRUD',
      email: `tools-crud-${crypto.randomUUID()}@example.com`,
    })
    const token = await getAccessToken(cookie)

    const created = await mcpTool<{ todo: { id: number; title: string; memo: string | null; isDone: boolean } }>(
      token,
      'todo-create',
      { title: 'mcp crud' },
    )
    expect(created.todo.title).toBe('mcp crud')
    const id = created.todo.id

    const listed = await mcpTool<{ todos: Array<{ id: number }> }>(token, 'todo-list', {})
    expect(listed.todos.map((t) => t.id)).toContain(id)

    const fetched = await mcpTool<{ todo: { id: number; title: string } }>(token, 'todo-get', { id })
    expect(fetched.todo.title).toBe('mcp crud')

    const updated = await mcpTool<{ todo: { title: string; memo: string | null; dueDate: string | null } }>(
      token,
      'todo-update',
      { id, title: 'mcp crud edited', memo: 'note', dueDate: '2026-12-10' },
    )
    expect(updated.todo.title).toBe('mcp crud edited')
    expect(updated.todo.memo).toBe('note')
    expect(updated.todo.dueDate).toBe('2026-12-10')

    const done = await mcpTool<{ todo: { isDone: boolean } }>(token, 'todo-set-done', { id, isDone: true })
    expect(done.todo.isDone).toBe(true)

    const undone = await mcpTool<{ todo: { isDone: boolean } }>(token, 'todo-set-done', { id, isDone: false })
    expect(undone.todo.isDone).toBe(false)

    const deleted = await mcpTool<{ deleted: boolean }>(token, 'todo-delete', { id })
    expect(deleted.deleted).toBe(true)

    const after = await mcpTool<{ todos: Array<{ id: number }> }>(token, 'todo-list', {})
    expect(after.todos.map((t) => t.id)).not.toContain(id)
  })

  it('validates title, memo, due date, focus date, and recurrence like the UI', async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: 'Tools Validation',
      email: `tools-validation-${crypto.randomUUID()}@example.com`,
    })
    const token = await getAccessToken(cookie)

    const emptyTitle = await mcpTool<{ error: string }>(token, 'todo-create', { title: '' })
    expect(emptyTitle.error).toContain('タイトルを入力してください')

    const longTitle = await mcpTool<{ error: string }>(token, 'todo-create', { title: 'a'.repeat(201) })
    expect(longTitle.error).toContain('タイトルは200文字以内')

    const longMemo = await mcpTool<{ error: string }>(token, 'todo-create', {
      title: 'memo check',
      memo: 'a'.repeat(5001),
    })
    expect(longMemo.error).toContain('メモは5000文字以内')

    const badDate = await mcpTool<{ error: string }>(token, 'todo-create', {
      title: 'date check',
      dueDate: '2026-02-30',
    })
    expect(badDate.error).toContain('YYYY-MM-DD')

    const oneSided = await mcpTool<{ error: string }>(token, 'todo-create', {
      title: 'rec check',
      recurrenceInterval: 1,
    })
    expect(oneSided.error).toContain('繰り返しの単位を選択してください')

    const noDue = await mcpTool<{ error: string }>(token, 'todo-create', {
      title: 'rec nodue',
      recurrenceInterval: 1,
      recurrenceUnit: 'week',
    })
    expect(noDue.error).toContain('繰り返しを設定するには締め切り日を入力してください')
  })

  it('spawns the next todo when completing one with recurrence', async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: 'Tools Recurrence',
      email: `tools-rec-${crypto.randomUUID()}@example.com`,
    })
    const token = await getAccessToken(cookie)

    const created = await mcpTool<{ todo: { id: number } }>(token, 'todo-create', {
      title: `repeat ${crypto.randomUUID()}`,
      dueDate: '2026-12-14',
      recurrenceInterval: 1,
      recurrenceUnit: 'week',
      recurrenceWeekdays: [1, 3],
    })
    await mcpTool(token, 'todo-set-done', { id: created.todo.id, isDone: true })

    const listed = await mcpTool<{ todos: Array<{ id: number; dueDate: string | null; isDone: boolean }> }>(
      token,
      'todo-list',
      {},
    )
    expect(listed.todos.length).toBeGreaterThanOrEqual(2)
    const spawned = listed.todos.filter((t) => t.id !== created.todo.id)
    expect(spawned.some((t) => t.dueDate === '2026-12-16' && t.isDone === false)).toBe(true)
  })

  it('cannot touch another users todos', async () => {
    const cookieA = await createTestSession(env.DB, TEST_SECRET, {
      name: 'Tools Owner',
      email: `tools-owner-${crypto.randomUUID()}@example.com`,
    })
    const cookieB = await createTestSession(env.DB, TEST_SECRET, {
      name: 'Tools Other',
      email: `tools-other-${crypto.randomUUID()}@example.com`,
    })
    const tokenA = await getAccessToken(cookieA)
    const tokenB = await getAccessToken(cookieB)

    const created = await mcpTool<{ todo: { id: number } }>(tokenA, 'todo-create', { title: 'owner todo' })

    for (const [name, args] of [
      ['todo-get', { id: created.todo.id }],
      ['todo-update', { id: created.todo.id, title: 'hijack' }],
      ['todo-set-done', { id: created.todo.id, isDone: true }],
      ['todo-delete', { id: created.todo.id }],
    ] as const) {
      const res = await mcpCall(tokenB, 'tools/call', { name, arguments: args }, { 'Mcp-Name': name })
      expect(res.status).toBe(200)
      const body = (await res.json()) as { result?: { isError?: boolean } }
      expect(body.result?.isError).toBe(true)
    }

    const still = await mcpTool<{ todo: { title: string; isDone: boolean } }>(tokenA, 'todo-get', {
      id: created.todo.id,
    })
    expect(still.todo.title).toBe('owner todo')
    expect(still.todo.isDone).toBe(false)
  })

  it('coerces types like the UI (string interval, focus date, clearing)', async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: 'Tools Coercion',
      email: `tools-coercion-${crypto.randomUUID()}@example.com`,
    })
    const token = await getAccessToken(cookie)
    const { todayDateString } = await import('./lib/todos')
    const today = todayDateString(new Date())

    const fromString = await mcpTool<{ todo: { id: number; recurrenceInterval: number } }>(
      token,
      'todo-create',
      {
        title: 'string interval',
        dueDate: '2026-12-14',
        recurrenceInterval: '1',
        recurrenceUnit: 'week',
        recurrenceWeekdays: ['1'],
      },
    )
    expect(fromString.todo.recurrenceInterval).toBe(1)

    const floatInterval = await mcpTool<{ error: string }>(token, 'todo-create', {
      title: 'float interval',
      dueDate: '2026-12-14',
      recurrenceInterval: 1.5,
      recurrenceUnit: 'week',
      recurrenceWeekdays: [1],
    })
    expect(floatInterval.error).toContain('繰り返しの間隔は1から99の整数で入力してください')

    const badUnit = await mcpTool<{ error: string }>(token, 'todo-create', {
      title: 'bad unit',
      dueDate: '2026-12-10',
      recurrenceInterval: 1,
      recurrenceUnit: 'hour',
    })
    expect(badUnit.error).toContain('繰り返しの単位')

    const withToday = await mcpTool<{ todo: { id: number; focusDate: string | null } }>(
      token,
      'todo-create',
      { title: 'today me', isToday: true },
    )
    expect(withToday.todo.focusDate).toBe(today)

    const cleared = await mcpTool<{ todo: { memo: string | null; focusDate: string | null } }>(
      token,
      'todo-update',
      { id: withToday.todo.id, memo: null, isToday: false },
    )
    expect(cleared.todo.memo).toBeNull()
    expect(cleared.todo.focusDate).toBeNull()
  })
})
