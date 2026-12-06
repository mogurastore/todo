import { generateKeyBetween } from 'fractional-indexing'

export function positionAfter(last: string | null | undefined): string {
  return generateKeyBetween(last, null)
}
