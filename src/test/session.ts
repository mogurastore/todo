import { drizzle } from 'drizzle-orm/d1'
import * as schema from '../db/schema'

function signCookieValue(token: string, secret: string): Promise<string> {
  return (async () => {
    const encoder = new TextEncoder()
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    )
    const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(token))
    const base64 = btoa(String.fromCharCode(...new Uint8Array(signature)))
    return encodeURIComponent(`${token}.${base64}`)
  })()
}

export async function createTestSession(
  db: D1Database,
  secret: string,
  user: { name?: string; email?: string; image?: string } = {},
) {
  const orm = drizzle(db, { schema })
  const userId = crypto.randomUUID()
  const token = crypto.randomUUID().replace(/-/g, '')
  const now = new Date()
  await orm.insert(schema.user).values({
    id: userId,
    name: user.name ?? 'Test User',
    email: user.email ?? 'test@example.com',
    emailVerified: true,
    image: user.image,
    createdAt: now,
    updatedAt: now,
  })
  await orm.insert(schema.session).values({
    id: crypto.randomUUID(),
    token,
    userId,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    createdAt: now,
    updatedAt: now,
  })
  const signed = await signCookieValue(token, secret)
  return `better-auth.session_token=${signed}`
}
