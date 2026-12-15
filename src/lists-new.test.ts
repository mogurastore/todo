import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import app from './index'
import { TEST_SECRET } from './test/env'
import { createTestSession } from './test/session'

function formBody(params: Record<string, string>) {
  return new URLSearchParams(params).toString()
}

async function createUserSession(name: string) {
  const email = `${name.replace(/[^a-zA-Z0-9]/g, '')}-${crypto.randomUUID()}@example.com`
  const cookie = await createTestSession(env.DB, TEST_SECRET, { name, email })
  return { cookie, email }
}

describe('List作成画面', () => {
  it('メニュー末尾にリスト作成リンクを表示する', async () => {
    const { cookie } = await createUserSession('List New Menu')
    const res = await app.request('/', { headers: { cookie } })
    expect(res.status).toBe(200)
    const text = await res.text()
    const detailsStart = text.indexOf('<details')
    const detailsEnd = text.indexOf('</details>')
    expect(detailsStart).toBeGreaterThanOrEqual(0)
    const menuHtml = text.slice(detailsStart, detailsEnd)
    expect(menuHtml).toContain('href="/lists/new"')
    expect(menuHtml).toContain('リストを作成')
  })

  it('作成画面を表示する', async () => {
    const { cookie } = await createUserSession('List New Page')
    const res = await app.request('/lists/new', { headers: { cookie } })
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).toContain('リストの作成')
    expect(text).toContain('action="/lists"')
    expect(text).toContain('aria-label="リスト名"')
    expect(text).toContain('>作成</button>')
    expect(text).not.toContain('戻る')
  })

  it('空名は400で再表示する', async () => {
    const { cookie } = await createUserSession('List New Invalid')
    const res = await app.request('/lists', {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ name: '' }),
    })
    expect(res.status).toBe(400)
    expect(await res.text()).toContain('リスト名を入力してください')
  })

  it('前後空白を除去して保存し201文字は400にする', async () => {
    const { cookie } = await createUserSession('List New Trim')
    const res = await app.request('/lists', {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ name: '  padded  ' }),
    })
    expect(res.status).toBe(302)
    const detail = await app.request(res.headers.get('location')!, { headers: { cookie } })
    expect(await detail.text()).toContain('padded')
    const tooLong = await app.request('/lists', {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ name: 'あ'.repeat(201) }),
    })
    expect(tooLong.status).toBe(400)
  })

  it('作成成功で作成したListへリダイレクトする', async () => {
    const { cookie } = await createUserSession('List New Create')
    const name = `new list ${crypto.randomUUID()}`
    const res = await app.request('/lists', {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ name }),
    })
    expect(res.status).toBe(302)
    const location = res.headers.get('location')!
    expect(location).toMatch(/^\/lists\/\d+$/)
    const detail = await app.request(location, { headers: { cookie } })
    expect(detail.status).toBe(200)
    const detailText = await detail.text()
    expect(detailText).toContain(name)
    expect(detailText).toContain('まだTodoがありません')
  })
})
