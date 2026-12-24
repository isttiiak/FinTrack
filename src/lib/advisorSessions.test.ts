import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildChatHistory,
  ADVISOR_SESSIONS_KEY,
  LEGACY_ADVISOR_SESSION_KEY,
  buildFollowUpSuggestions,
  createAdvisorMessage,
  createAdvisorSession,
  deriveSessionTitle,
  filterAdvisorSessions,
  formatSessionMarkdown,
  loadAdvisorSessions,
  saveAdvisorSessions,
  sortAdvisorSessions,
} from '@/lib/advisorSessions'

function makeStorageMock(): Storage {
  const store = new Map<string, string>()
  return {
    get length() { return store.size },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => { store.delete(k) },
    setItem: (k: string, v: string) => { store.set(k, String(v)) },
  }
}

describe('advisorSessions', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', makeStorageMock())
    vi.stubGlobal('sessionStorage', makeStorageMock())
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('derives clean titles, sorts pinned first, and filters by title or message text', () => {
    expect(deriveSessionTitle('   How can I save\nmore money?   ')).toBe('How can I save more money?')
    const longTitle = deriveSessionTitle(
      'Can you compare all of my spending habits across 2024 and 2025 and suggest cuts?',
    )
    expect(longTitle.length).toBeLessThanOrEqual(53)
    expect(longTitle.endsWith('…')).toBe(true)

    const s1 = { ...createAdvisorSession({ title: 'Older pinned' }), pinned: true, updatedAt: '2026-01-01T00:00:00Z' }
    const s2 = {
      ...createAdvisorSession({ title: 'Recent budget chat' }),
      updatedAt: '2026-12-20T00:00:00Z',
      messages: [createAdvisorMessage({ role: 'user', text: 'Analyze my coffee spending' })],
    }

    const sorted = sortAdvisorSessions([s2, s1])
    expect(sorted[0].id).toBe(s1.id)
    expect(filterAdvisorSessions([s1, s2], 'coffee')).toHaveLength(1)
    expect(filterAdvisorSessions([s1, s2], 'coffee')[0].id).toBe(s2.id)
  })

  it('filters out error messages on save and migrates legacy sessionStorage chat once', () => {
    sessionStorage.setItem(
      LEGACY_ADVISOR_SESSION_KEY,
      JSON.stringify([
        { role: 'user', text: 'Compare 2024 vs 2025' },
        { role: 'ai', text: '2025 was 12% lower.' },
      ]),
    )
    const migrated = loadAdvisorSessions()
    expect(migrated).toHaveLength(1)
    expect(migrated[0].title).toBe('Compare 2024 vs 2025')
    expect(sessionStorage.getItem(LEGACY_ADVISOR_SESSION_KEY)).toBeNull()
    expect(localStorage.getItem(ADVISOR_SESSIONS_KEY)).toBeTruthy()

    const s = createAdvisorSession({ title: 'Test' })
    s.messages = [
      createAdvisorMessage({ role: 'user', text: 'Hi' }),
      createAdvisorMessage({ role: 'ai', text: 'Error: fail', isError: true }),
    ]
    saveAdvisorSessions([s])
    const reloaded = loadAdvisorSessions()
    expect(reloaded[0].messages).toHaveLength(1)
    expect(reloaded[0].messages[0].text).toBe('Hi')
  })

  it('exports clean markdown and generates contextual follow-up suggestions', () => {
    const s = createAdvisorSession({ scope: 'all_time', focus: 'wealth', title: 'Wealth plan' })
    s.messages = [
      createAdvisorMessage({ role: 'user', text: 'Review portfolio' }),
      createAdvisorMessage({ role: 'ai', text: 'Looks diversified.' }),
    ]
    const md = formatSessionMarkdown(s)
    expect(md).toContain('# Wealth plan')
    expect(md).toContain('All-Time')
    expect(md).toContain('### You')
    expect(md).toContain('### AI Financial Advisor')

    const followUps = buildFollowUpSuggestions('Review my investment portfolio', 'Watch concentration', {
      expensesOnly: false,
    })
    expect(followUps).toHaveLength(3)
    expect(followUps.some((f) => f.toLowerCase().includes('risk concentration'))).toBe(true)
  })
})

describe('buildChatHistory', () => {
  it('keeps the newest turns within the size limit and drops errors', () => {
    const msgs = Array.from({ length: 10 }, (_, i) =>
      createAdvisorMessage({ role: i % 2 ? 'ai' : 'user', text: `${i} ${'x'.repeat(2000)}` }),
    )
    const history = buildChatHistory([...msgs, createAdvisorMessage({ role: 'ai', text: 'Error', isError: true })])
    expect(history).toHaveLength(3)
    expect(history[2].content.startsWith('9 ')).toBe(true)
    expect(history.reduce((n, m) => n + m.content.length, 0)).toBeLessThan(4_100)
  })
})
