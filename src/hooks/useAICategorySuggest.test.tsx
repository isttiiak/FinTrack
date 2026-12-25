// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useAICategorySuggest } from '@/hooks/useAICategorySuggest'
import { grantAIConsent, revokeAIConsent } from '@/lib/aiPrivacy'
import { groqChat } from '@/lib/groq'
import type { Category } from '@/types/expense.types'

vi.mock('@/lib/groq', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/groq')>()
  return {
    ...actual,
    groqChat: vi.fn(),
  }
})

const categories: Category[] = [
  {
    id: 'c1',
    user_id: 'u1',
    name: 'Food',
    main_group: 'Food',
    type: 'Expense',
    color_hex: '#4FA981',
    is_default: true,
    created_at: '',
  },
  {
    id: 'c2',
    user_id: 'u1',
    name: 'Coffee',
    main_group: 'Coffee',
    type: 'Expense',
    color_hex: '#C2A24E',
    is_default: true,
    created_at: '',
  },
]

describe('useAICategorySuggest', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
    localStorage.setItem('groq_api_key', 'gsk_test')
    grantAIConsent()
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
    localStorage.clear()
  })

  it('does not call groqChat when pencekeep_ai_enabled is false or consent is missing', async () => {
    localStorage.setItem('pencekeep_ai_enabled', 'false')
    const { result, unmount } = renderHook(() => useAICategorySuggest('Starbucks latte', categories, ''))
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    expect(groqChat).not.toHaveBeenCalled()
    expect(result.current.suggestedCategory).toBeNull()
    expect(result.current.loading).toBe(false)
    unmount()

    localStorage.setItem('pencekeep_ai_enabled', 'true')
    revokeAIConsent()
    renderHook(() => useAICategorySuggest('Starbucks latte', categories, ''))
    await act(async () => {
      vi.advanceTimersByTime(1000)
    })
    expect(groqChat).not.toHaveBeenCalled()
  })

  it('normalizes quoted/punctuated model output and passes AbortSignal', async () => {
    vi.mocked(groqChat).mockResolvedValueOnce('"Coffee (Coffee)."')
    const { result } = renderHook(() => useAICategorySuggest('Iced latte at cafe', categories, ''))

    await act(async () => {
      vi.advanceTimersByTime(950)
    })
    await act(async () => {
      await Promise.resolve()
    })

    expect(groqChat).toHaveBeenCalledTimes(1)
    const opts = vi.mocked(groqChat).mock.calls[0][2]
    expect(opts?.maxTokens).toBe(120)
    expect(opts?.signal).toBeInstanceOf(AbortSignal)
    expect(result.current.suggestedCategory?.id).toBe('c2')
    expect(result.current.loading).toBe(false)
  })

  it('aborts in-flight request and clears loading when description drops below 4 chars', async () => {
    let capturedSignal: AbortSignal | undefined
    vi.mocked(groqChat).mockImplementation((_sys, _usr, opts) => {
      capturedSignal = opts?.signal
      return new Promise(() => {}) // never resolves
    })

    const { result, rerender } = renderHook(
      ({ desc }) => useAICategorySuggest(desc, categories, ''),
      { initialProps: { desc: 'Lunch meeting' } },
    )

    await act(async () => {
      vi.advanceTimersByTime(950)
    })
    expect(result.current.loading).toBe(true)
    expect(capturedSignal?.aborted).toBe(false)

    rerender({ desc: 'Lu' })
    expect(capturedSignal?.aborted).toBe(true)
    expect(result.current.loading).toBe(false)
    expect(result.current.suggestedCategory).toBeNull()
  })
})
