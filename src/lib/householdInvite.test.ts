import { describe, expect, it } from 'vitest'
import { isValidInviteCode, normalizeInviteCode } from './householdInvite'

describe('normalizeInviteCode', () => {
  it('lower-cases and trims a typed code', () => {
    expect(normalizeInviteCode('  A1b2C3d4e5 ')).toBe('a1b2c3d4e5')
  })

  it('preserves hyphens in custom invite codes while stripping leading/trailing hyphens', () => {
    expect(normalizeInviteCode('  Flat-4B-Dhaka  ')).toBe('flat-4b-dhaka')
    expect(normalizeInviteCode('--flat--4b--')).toBe('flat-4b')
  })

  it('pulls the code out of a pasted invite link', () => {
    expect(normalizeInviteCode('https://example.com/household?join=a1b2c3d4e5')).toBe('a1b2c3d4e5')
    expect(normalizeInviteCode('https://example.com/household?x=1&join=Flat-4B#top')).toBe('flat-4b')
  })

  it('drops stray punctuation from copy-paste', () => {
    expect(normalizeInviteCode('"a1b2c3d4e5".')).toBe('a1b2c3d4e5')
  })

  it('returns empty for blank input', () => {
    expect(normalizeInviteCode('   ')).toBe('')
  })
})

describe('isValidInviteCode', () => {
  it('accepts 8-24 char lowercase alphanumeric & hyphenated codes', () => {
    expect(isValidInviteCode('flat-4b-dhaka')).toBe(true)
    expect(isValidInviteCode('a1b2c3d4')).toBe(true)
    expect(isValidInviteCode('a1b2c3d4e5f6a1b2c3d4e5f6')).toBe(true)
  })

  it('rejects too short, too long, uppercase, or edge-hyphen codes', () => {
    expect(isValidInviteCode('flat-4b')).toBe(false)
    expect(isValidInviteCode('a'.repeat(25))).toBe(false)
    expect(isValidInviteCode('Flat-4B')).toBe(false)
    expect(isValidInviteCode('-flat-4bx')).toBe(false)
    expect(isValidInviteCode('flat-4bx-')).toBe(false)
  })
})
