import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import { drizzle } from 'drizzle-orm/d1'
import { eq } from 'drizzle-orm'
import * as schema from '../auth-schema'
import app from './index'
import { TEST_SECRET } from './test/env'
import { createTestSession } from './test/session'
import { ensureDefaultList, renameListForUser } from './lib/lists'

function formBody(params: Record<string, string>) {
  return new URLSearchParams(params).toString()
}

async function createUserSession(name: string) {
  const email = `${name.replace(/[^a-zA-Z0-9]/g, '')}-${crypto.randomUUID()}@example.com`
  const cookie = await createTestSession(env.DB, TEST_SECRET, { name, email })
  return { cookie, email }
}

describe('Seam A: renameListForUser', () => {
  it('renames a non-default list', async () => {
    const orm = drizzle(env.DB, { schema })
    const { email } = await createUserSession('Rename Lib')
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'before', isDefault: false, position: 'a1' })
      .returning()
    const renamed = await renameListForUser(env.DB, second.id, user.id, 'after')
    expect(renamed?.name).toBe('after')
  })

  it('refuses to rename the default list', async () => {
    const orm = drizzle(env.DB, { schema })
    const { email } = await createUserSession('Rename Lib Default')
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    const def = await ensureDefaultList(env.DB, user.id)
    const renamed = await renameListForUser(env.DB, def.id, user.id, 'changed')
    expect(renamed).toBeNull()
    const [kept] = await orm.select().from(schema.list).where(eq(schema.list.id, def.id)).limit(1)
    expect(kept.name).toBe(def.name)
  })

  it('returns null for unknown and other users list', async () => {
    const alice = await createUserSession('Rename Lib Alice')
    const bob = await createUserSession('Rename Lib Bob')
    const orm = drizzle(env.DB, { schema })
    const [aliceUser] = await orm.select().from(schema.user).where(eq(schema.user.email, alice.email)).limit(1)
    const [bobUser] = await orm.select().from(schema.user).where(eq(schema.user.email, bob.email)).limit(1)
    await ensureDefaultList(env.DB, aliceUser.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: aliceUser.id, name: 'alice list', isDefault: false, position: 'a1' })
      .returning()
    expect(await renameListForUser(env.DB, 999999999, aliceUser.id, 'x')).toBeNull()
    expect(await renameListForUser(env.DB, second.id, bobUser.id, 'x')).toBeNull()
  })
})

describe('Seam B: POST /lists/:id/rename', () => {
  it('renames and redirects to the list detail', async () => {
    const { cookie, email } = await createUserSession('Rename Http')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'before-http', isDefault: false, position: 'a1' })
      .returning()
    const res = await app.request(`/lists/${second.id}/rename`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ name: 'after-http' }),
    })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(`/lists/${second.id}`)
    const detail = await app.request(`/lists/${second.id}`, { headers: { cookie } })
    expect(await detail.text()).toContain('after-http')
  })

  it('trims and rejects empty and too-long names with dialog open', async () => {
    const { cookie, email } = await createUserSession('Rename Http Invalid')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'before-invalid', isDefault: false, position: 'a1' })
      .returning()

    const empty = await app.request(`/lists/${second.id}/rename`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ name: '' }),
    })
    expect(empty.status).toBe(400)
    const emptyText = await empty.text()
    expect(emptyText).toContain('リスト名を入力してください')
    expect(emptyText).toContain('list-rename-dialog')
    expect(emptyText).toContain('open')

    const tooLong = await app.request(`/lists/${second.id}/rename`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ name: 'あ'.repeat(201) }),
    })
    expect(tooLong.status).toBe(400)
    expect(await tooLong.text()).toContain('リスト名は200文字以内で入力してください')

    const padded = await app.request(`/lists/${second.id}/rename`, {
      method: 'POST',
      headers: { cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ name: '  padded-name  ' }),
    })
    expect(padded.status).toBe(302)
    const detail = await app.request(`/lists/${second.id}`, { headers: { cookie } })
    expect(await detail.text()).toContain('padded-name')
  })

  it('refuses default list and unknown or other users list', async () => {
    const alice = await createUserSession('Rename Http Alice')
    const bob = await createUserSession('Rename Http Bob')
    const orm = drizzle(env.DB, { schema })
    const [aliceUser] = await orm.select().from(schema.user).where(eq(schema.user.email, alice.email)).limit(1)
    const aliceDef = await ensureDefaultList(env.DB, aliceUser.id)

    const defRes = await app.request(`/lists/${aliceDef.id}/rename`, {
      method: 'POST',
      headers: { cookie: alice.cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ name: 'changed' }),
    })
    expect(defRes.status).toBe(400)
    expect(await defRes.text()).toContain('デフォルトのリスト名は変更できません')

    const unknown = await app.request('/lists/999999999/rename', {
      method: 'POST',
      headers: { cookie: alice.cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ name: 'x' }),
    })
    expect(unknown.status).toBe(404)

    const other = await app.request(`/lists/${aliceDef.id}/rename`, {
      method: 'POST',
      headers: { cookie: bob.cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formBody({ name: 'x' }),
    })
    expect(other.status).toBe(404)
  })
})

describe('Seam C: GET /lists/:id rename UI', () => {
  it('shows dialog only for non-default lists', async () => {
    const { cookie, email } = await createUserSession('Rename UI')
    const orm = drizzle(env.DB, { schema })
    const [user] = await orm.select().from(schema.user).where(eq(schema.user.email, email)).limit(1)
    const def = await ensureDefaultList(env.DB, user.id)
    const [second] = await orm
      .insert(schema.list)
      .values({ userId: user.id, name: 'ui-second', isDefault: false, position: 'a1' })
      .returning()

    const secondPage = await app.request(`/lists/${second.id}`, { headers: { cookie } })
    const secondText = await secondPage.text()
    expect(secondText).toContain('名前を変更')
    expect(secondText).toContain('list-rename-dialog')
    expect(secondText).toContain(`/lists/${second.id}/rename`)

    const defPage = await app.request(`/lists/${def.id}`, { headers: { cookie } })
    const defText = await defPage.text()
    expect(defText).not.toContain('名前を変更')
    expect(defText).not.toContain('list-rename-dialog')
  })
})
