import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'

const doc = {
  client_id: 'https://client.plan-test/mcp-client.json',
  client_name: 'Plan Test Client',
  redirect_uris: ['https://client.plan-test/callback'],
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
  if (url === 'https://client.plan-test/mcp-client.json') {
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

const CLIENT_ID = 'https://client.plan-test/mcp-client.json'
const REDIRECT_URI = 'https://client.plan-test/callback'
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

describe('MCP today and plan candidates', () => {
  it('lists plan tools', async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: 'Plan List',
      email: `plan-list-${crypto.randomUUID()}@example.com`,
    })
    const token = await getAccessToken(cookie)
    const res = await mcpCall(token, 'tools/list', {})
    expect(res.status).toBe(200)
    const body = (await res.json()) as { result?: { tools?: Array<{ name: string }> } }
    const names = body.result?.tools?.map((t) => t.name) ?? []
    for (const name of ['plan-candidates', 'plan-add']) {
      expect(names).toContain(name)
    }
  })

  it('lists only today todos', async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: 'Plan Today',
      email: `plan-today-${crypto.randomUUID()}@example.com`,
    })
    const token = await getAccessToken(cookie)
    const { todayDateString } = await import('./lib/todos')
    const today = todayDateString(new Date())

    const withToday = await mcpTool<{ todo: { id: number } }>(token, 'todo-create', {
      title: 'today target',
      isToday: true,
    })
    await mcpTool(token, 'todo-create', { title: 'not today' })

    const listed = await mcpTool<{ todos: Array<{ id: number; focusDate: string | null }> }>(
      token,
      'todo-list',
      { todayOnly: true },
    )
    expect(listed.todos.map((t) => t.id)).toContain(withToday.todo.id)
    expect(listed.todos.length).toBeGreaterThanOrEqual(1)
    for (const t of listed.todos) {
      expect(t.focusDate).toBe(today)
    }
  })

  it('returns candidates grouped by carryover, due date, and recent', async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: 'Plan Candidates',
      email: `plan-cand-${crypto.randomUUID()}@example.com`,
    })
    const token = await getAccessToken(cookie)

    const late = await mcpTool<{ todo: { id: number } }>(token, 'todo-create', {
      title: `late ${crypto.randomUUID()}`,
      dueDate: '2026-12-20',
    })
    const early = await mcpTool<{ todo: { id: number } }>(token, 'todo-create', {
      title: `early ${crypto.randomUUID()}`,
      dueDate: '2026-12-11',
    })
    const todayTodo = await mcpTool<{ todo: { id: number } }>(token, 'todo-create', {
      title: 'today excluded',
      isToday: true,
    })

    const listed = await mcpTool<{
      carryover: Array<{ id: number }>
      byDueDate: Array<{ id: number; dueDate: string | null }>
      recent: Array<{ id: number }>
    }>(token, 'plan-candidates', {})
    expect(Array.isArray(listed.carryover)).toBe(true)
    const dueIds = listed.byDueDate.map((t) => t.id)
    expect(dueIds).toContain(early.todo.id)
    expect(dueIds).toContain(late.todo.id)
    expect(dueIds.indexOf(early.todo.id)).toBeLessThan(dueIds.indexOf(late.todo.id))
    const dueDates = listed.byDueDate.map((t) => t.dueDate)
    expect([...dueDates].sort()).toEqual(dueDates)
    const allIds = [...listed.carryover.map((t) => t.id), ...dueIds, ...listed.recent.map((t) => t.id)]
    expect(allIds).not.toContain(todayTodo.todo.id)
  })

  it('adds a candidate to today', async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: 'Plan Add',
      email: `plan-add-${crypto.randomUUID()}@example.com`,
    })
    const token = await getAccessToken(cookie)
    const { todayDateString } = await import('./lib/todos')
    const today = todayDateString(new Date())

    const created = await mcpTool<{ todo: { id: number } }>(token, 'todo-create', {
      title: `candidate ${crypto.randomUUID()}`,
    })
    const added = await mcpTool<{ todo: { id: number; focusDate: string | null } }>(token, 'plan-add', {
      id: created.todo.id,
    })
    expect(added.todo.focusDate).toBe(today)

    const todayList = await mcpTool<{ todos: Array<{ id: number }> }>(token, 'todo-list', {
      todayOnly: true,
    })
    expect(todayList.todos.map((t) => t.id)).toContain(created.todo.id)
  })

  it('rejects adding a completed candidate to today', async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: 'Plan Done',
      email: `plan-done-${crypto.randomUUID()}@example.com`,
    })
    const token = await getAccessToken(cookie)
    const created = await mcpTool<{ todo: { id: number } }>(token, 'todo-create', {
      title: 'done candidate',
    })
    await mcpTool(token, 'todo-set-done', { id: created.todo.id, isDone: true })
    const res = await mcpCall(token, 'tools/call', { name: 'plan-add', arguments: { id: created.todo.id } }, { 'Mcp-Name': 'plan-add' })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { result?: { isError?: boolean } }
    expect(body.result?.isError).toBe(true)
  })

  it('rejects adding another users candidate to today', async () => {
    const cookieA = await createTestSession(env.DB, TEST_SECRET, {
      name: 'Plan Owner',
      email: `plan-owner-${crypto.randomUUID()}@example.com`,
    })
    const cookieB = await createTestSession(env.DB, TEST_SECRET, {
      name: 'Plan Other',
      email: `plan-other-${crypto.randomUUID()}@example.com`,
    })
    const tokenA = await getAccessToken(cookieA)
    const tokenB = await getAccessToken(cookieB)

    const created = await mcpTool<{ todo: { id: number } }>(tokenA, 'todo-create', {
      title: 'owner candidate',
    })
    const res = await mcpCall(tokenB, 'tools/call', { name: 'plan-add', arguments: { id: created.todo.id } }, { 'Mcp-Name': 'plan-add' })
    expect(res.status).toBe(200)
    const body = (await res.json()) as { result?: { isError?: boolean } }
    expect(body.result?.isError).toBe(true)
  })
})
