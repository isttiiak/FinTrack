import { describe, expect, it } from 'vitest'
import { detectDateOrder, parseFlexibleDate } from '@/lib/flexibleDate'

describe('parseFlexibleDate', () => {
  it.each([
    ['2026-12-05', 'DMY', '2026-12-05'],
    ['2026/12/05 14:30', 'MDY', '2026-12-05'],
    ['05/12/2026 14:30', 'DMY', '2026-12-05'],
    ['05/12/2026', 'MDY', '2026-05-12'],
    ['5.12.26', 'DMY', '2026-12-05'],
    ['05-DEC-26', 'DMY', '2026-12-05'],
    ['5 December 2026', 'MDY', '2026-12-05'],
    ['Dec 5, 2026', 'DMY', '2026-12-05'],
  ] as const)('reads %s as %s', (text, order, expected) => {
    expect(parseFlexibleDate(text, order)).toBe(expected)
  })

  it('rejects impossible dates and other text', () => {
    expect(parseFlexibleDate('31/02/2026', 'DMY')).toBeNull()
    expect(parseFlexibleDate('25/12/2026', 'MDY')).toBeNull()
    expect(parseFlexibleDate('Opening balance', 'DMY')).toBeNull()
  })
})

describe('detectDateOrder', () => {
  it('uses the first unambiguous value, else the fallback', () => {
    expect(detectDateOrder(['01/02/2026', '25/02/2026'], 'MDY')).toBe('DMY')
    expect(detectDateOrder(['01/02/2026', '02/25/2026'], 'DMY')).toBe('MDY')
    expect(detectDateOrder(['01/02/2026'], 'MDY')).toBe('MDY')
  })
})
