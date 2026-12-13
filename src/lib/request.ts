import type { Context } from 'hono'

export type ReturnTo = '/' | '/all'

export function parseNumericId(param: string): number | null {
  if (!/^\d+$/.test(param)) {
    return null
  }
  const id = Number(param)
  return Number.isSafeInteger(id) ? id : null
}

export function parseCheckbox(value: unknown): boolean {
  if (value === true) {
    return true
  }
  if (typeof value !== 'string') {
    return false
  }
  return value === 'on' || value === 'true' || value === '1'
}

export function toStringList(value: unknown): string[] {
  if (value === undefined || value === null) {
    return []
  }
  const list = Array.isArray(value) ? value : [value]
  const out: string[] = []
  for (const item of list) {
    if (typeof item === 'string') {
      out.push(item)
    } else if (typeof item === 'number' && Number.isInteger(item)) {
      out.push(String(item))
    }
  }
  return out
}

export function resolveReturnTo(value: unknown): ReturnTo {
  return value === '/all' || value === '/' ? value : '/'
}

export function resolveReturnToFromRequest(c: Context): ReturnTo {
  const fromQuery = c.req.query('returnTo')
  if (fromQuery === '/all' || fromQuery === '/') {
    return fromQuery
  }
  return '/'
}
