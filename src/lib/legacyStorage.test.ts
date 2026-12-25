// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { moveLegacyKeys } from '@/lib/legacyStorage'

describe('moveLegacyKeys', () => {
  beforeEach(() => localStorage.clear())

  it('moves every setting saved under the old name and leaves the rest alone', () => {
    localStorage.setItem('fintrack_last_method', 'Card')
    localStorage.setItem('fintrack_ai_enabled', 'false')
    localStorage.setItem('groq_model', 'some-model')
    moveLegacyKeys(localStorage)

    expect(localStorage.getItem('pencekeep_last_method')).toBe('Card')
    expect(localStorage.getItem('pencekeep_ai_enabled')).toBe('false')
    expect(localStorage.getItem('groq_model')).toBe('some-model')
    expect(localStorage.length).toBe(3)
  })

  it('keeps a value already saved under the new name', () => {
    localStorage.setItem('fintrack_last_method', 'Cash')
    localStorage.setItem('pencekeep_last_method', 'Card')
    moveLegacyKeys(localStorage)

    expect(localStorage.getItem('pencekeep_last_method')).toBe('Card')
    expect(localStorage.getItem('fintrack_last_method')).toBeNull()
  })
})
