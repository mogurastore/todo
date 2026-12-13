import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'

const doc = {
  client_id: 'https://client.subtask-test/mcp-client.json',
  client_name: 'Subtask Test Client',
  redirect_uris: ['https://client.subtask-test/callback'],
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
  if (url === 'https://client.subtask-test/mcp-client.json') {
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

const CLIENT_ID = 'https://client.subtask-test/mcp-client.json'
const REDIRECT_URI = 'https://client.subtask-test/callback'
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

describe('MCP subtask tools', () => {
  it('lists subtasks with subtask-list', async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: 'Subtask List',
      email: `subtask-list-${crypto.randomUUID()}@example.com`,
    })
    const token = await getAccessToken(cookie)
    const created = await mcpTool<{ todo: { id: number } }>(token, 'todo-create', {
      title: `parent ${crypto.randomUUID()}`,
    })
    const todoId = created.todo.id
    await mcpTool(token, 'subtask-create', { todoId, title: 'sub1' })
    await mcpTool(token, 'subtask-create', { todoId, title: 'sub2' })
    const listed = await mcpTool<{ subtasks: Array<{ id: number; title: string; isDone: boolean }> }>(
      token,
      'subtask-list',
      { todoId },
    )
    expect(listed.subtasks.map((s) => s.title).sort()).toEqual(['sub1', 'sub2'])
  })

  it('creates, renames, toggles, and deletes subtasks', async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: 'Subtask CRUD',
      email: `subtask-crud-${crypto.randomUUID()}@example.com`,
    })
    const token = await getAccessToken(cookie)
    const created = await mcpTool<{ todo: { id: number } }>(token, 'todo-create', {
      title: `parent ${crypto.randomUUID()}`,
    })
    const todoId = created.todo.id

    const sub = await mcpTool<{ subtask: { id: number; title: string; isDone: boolean } }>(
      token,
      'subtask-create',
      { todoId, title: 'first' },
    )
    expect(sub.subtask.title).toBe('first')
    expect(sub.subtask.isDone).toBe(false)
    const id = sub.subtask.id

    const renamed = await mcpTool<{ subtask: { title: string } }>(token, 'subtask-update', {
      id,
      title: 'renamed',
    })
    expect(renamed.subtask.title).toBe('renamed')

    const done = await mcpTool<{ subtask: { isDone: boolean } }>(token, 'subtask-set-done', {
      id,
      isDone: true,
    })
    expect(done.subtask.isDone).toBe(true)

    const deleted = await mcpTool<{ deleted: boolean }>(token, 'subtask-delete', { id })
    expect(deleted.deleted).toBe(true)

    const listed = await mcpTool<{ subtasks: Array<{ id: number }> }>(token, 'subtask-list', { todoId })
    expect(listed.subtasks.map((s) => s.id)).not.toContain(id)
  })

  it('embeds subtasks in todo-get and todo-list', async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: 'Subtask Embed',
      email: `subtask-embed-${crypto.randomUUID()}@example.com`,
    })
    const token = await getAccessToken(cookie)
    const created = await mcpTool<{ todo: { id: number } }>(token, 'todo-create', {
      title: `parent ${crypto.randomUUID()}`,
    })
    const todoId = created.todo.id
    await mcpTool(token, 'subtask-create', { todoId, title: 'embedded' })

    const fetched = await mcpTool<{
      todo: { id: number; subtasks: Array<{ id: number; title: string; isDone: boolean }> }
    }>(token, 'todo-get', { id: todoId })
    expect(fetched.todo.subtasks.map((s) => s.title)).toContain('embedded')
    expect(fetched.todo.subtasks[0]).not.toHaveProperty('position')

    const listed = await mcpTool<{
      todos: Array<{ id: number; subtasks: Array<{ title: string }> }>
    }>(token, 'todo-list', {})
    const row = listed.todos.find((t) => t.id === todoId)!
    expect(row.subtasks.map((s) => s.title)).toContain('embedded')
  })

  it('validates and isolates owners like HTTP', async () => {
    const cookieA = await createTestSession(env.DB, TEST_SECRET, {
      name: 'Subtask Owner',
      email: `subtask-owner-${crypto.randomUUID()}@example.com`,
    })
    const cookieB = await createTestSession(env.DB, TEST_SECRET, {
      name: 'Subtask Other',
      email: `subtask-other-${crypto.randomUUID()}@example.com`,
    })
    const tokenA = await getAccessToken(cookieA)
    const tokenB = await getAccessToken(cookieB)
    const created = await mcpTool<{ todo: { id: number } }>(tokenA, 'todo-create', {
      title: `parent ${crypto.randomUUID()}`,
    })
    const todoId = created.todo.id

    const empty = await mcpTool<{ error: string }>(tokenA, 'subtask-create', { todoId, title: '' })
    expect(empty.error).toContain('タイトルを入力してください')

    const long = await mcpTool<{ error: string }>(tokenA, 'subtask-create', {
      todoId,
      title: 'a'.repeat(201),
    })
    expect(long.error).toContain('200文字以内')

    const sub = await mcpTool<{ subtask: { id: number } }>(tokenA, 'subtask-create', {
      todoId,
      title: 'secret',
    })

    for (const [name, args] of [
      ['subtask-list', { todoId }],
      ['subtask-create', { todoId, title: 'hijack' }],
      ['subtask-update', { id: sub.subtask.id, title: 'hijack' }],
      ['subtask-set-done', { id: sub.subtask.id, isDone: true }],
      ['subtask-delete', { id: sub.subtask.id }],
    ] as const) {
      const res = await mcpCall(tokenB, 'tools/call', { name, arguments: args }, { 'Mcp-Name': name })
      expect(res.status).toBe(200)
      const body = (await res.json()) as { result?: { isError?: boolean } }
      expect(body.result?.isError).toBe(true)
    }
  })

  it('lists five subtask operations', async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: 'Subtask Tools List',
      email: `subtask-tools-${crypto.randomUUID()}@example.com`,
    })
    const token = await getAccessToken(cookie)
    const res = await mcpCall(token, 'tools/list', {})
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      result?: { tools?: Array<{ name: string }> }
    }
    const names = body.result?.tools?.map((t) => t.name) ?? []
    for (const name of ['subtask-list', 'subtask-create', 'subtask-update', 'subtask-set-done', 'subtask-delete']) {
      expect(names).toContain(name)
    }
  })

  it('duplicates subtasks as undone when completing a recurring todo', async () => {
    const cookie = await createTestSession(env.DB, TEST_SECRET, {
      name: 'Subtask Recurrence',
      email: `subtask-rec-${crypto.randomUUID()}@example.com`,
    })
    const token = await getAccessToken(cookie)
    const created = await mcpTool<{ todo: { id: number } }>(token, 'todo-create', {
      title: `repeat ${crypto.randomUUID()}`,
      dueDate: '2026-12-14',
      recurrenceInterval: 1,
      recurrenceUnit: 'day',
    })
    const todoId = created.todo.id
    const sub = await mcpTool<{ subtask: { id: number } }>(token, 'subtask-create', {
      todoId,
      title: 'item',
    })
    await mcpTool(token, 'subtask-set-done', { id: sub.subtask.id, isDone: true })
    await mcpTool(token, 'todo-set-done', { id: todoId, isDone: true })

    const listed = await mcpTool<{
      todos: Array<{ id: number; subtasks: Array<{ title: string; isDone: boolean }> }>
    }>(token, 'todo-list', {})
    const spawned = listed.todos.find((t) => t.id !== todoId)!
    expect(spawned.subtasks.map((s) => s.title)).toContain('item')
    expect(spawned.subtasks.every((s) => s.isDone === false)).toBe(true)
  })
})
