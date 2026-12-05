import { expect } from 'vitest'
import app from '../index'

export async function getDashboard(cookie: string): Promise<string> {
  const res = await app.request('/', { headers: { cookie } })
  expect(res.status).toBe(200)
  return res.text()
}
