import './legacyStorage'
import type { AdvisorScope } from './aiAdvisorContext'
import type { GroqMessage } from './groq'
import { sanitizeReceiptDraft, type ReceiptDraft } from './aiReceipt'

export const ADVISOR_SESSIONS_KEY = 'pencekeep_ai_advisor_sessions_v1'
export const LEGACY_ADVISOR_SESSION_KEY = 'pencekeep_ai_advisor_chat'
export const MAX_ADVISOR_SESSIONS = 25
export const MAX_MESSAGES_PER_SESSION = 80

export type AdvisorFocus = 'general' | 'budget' | 'wealth' | 'debt'

export interface AdvisorMessage {
  id: string
  role: 'user' | 'ai'
  text: string
  createdAt: string
  model?: string
  matchedCount?: number
  evidencePreview?: string
  scope?: AdvisorScope
  focus?: AdvisorFocus
  isError?: boolean
  photo?: boolean // the user sent a receipt photo; the photo itself is not kept
  receipt?: ReceiptDraft
}

export interface AdvisorSession {
  id: string
  title: string
  createdAt: string
  updatedAt: string
  pinned?: boolean
  scope: AdvisorScope
  focus: AdvisorFocus
  messages: AdvisorMessage[]
}

const VALID_SCOPES: AdvisorScope[] = ['all_time', 'this_year', 'selected_month']
const VALID_FOCUSES: AdvisorFocus[] = ['general', 'budget', 'wealth', 'debt']

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
}

export function createAdvisorMessage(
  partial: Omit<AdvisorMessage, 'id' | 'createdAt'> & { id?: string; createdAt?: string },
): AdvisorMessage {
  return {
    ...partial,
    id: partial.id ?? makeId('msg'),
    createdAt: partial.createdAt ?? new Date().toISOString(),
  }
}

export function createAdvisorSession(opts?: {
  scope?: AdvisorScope
  focus?: AdvisorFocus
  title?: string
}): AdvisorSession {
  const now = new Date().toISOString()
  return {
    id: makeId('adv'),
    title: opts?.title?.trim() || 'New conversation',
    createdAt: now,
    updatedAt: now,
    pinned: false,
    scope: opts?.scope ?? 'all_time',
    focus: opts?.focus ?? 'general',
    messages: [],
  }
}

const HISTORY_MESSAGES = 8
const HISTORY_CHARS = 4_000
const HISTORY_CHARS_PER_REPLY = 1_200

// Recent turns sent along with a question. Long replies are shortened and the
// oldest turns go first: Groq's free tier counts the whole request, so an
// unlimited history made longer chats fail as "too large".
export function buildChatHistory(messages: AdvisorMessage[]): GroqMessage[] {
  const recent = messages.filter((m) => !m.isError && m.text.trim().length > 0).slice(-HISTORY_MESSAGES)
  const out: GroqMessage[] = []
  let used = 0
  for (const m of recent.reverse()) {
    const text = m.text.length > HISTORY_CHARS_PER_REPLY ? `${m.text.slice(0, HISTORY_CHARS_PER_REPLY)}…` : m.text
    if (used + text.length > HISTORY_CHARS) break
    used += text.length
    out.unshift(
      m.role === 'ai'
        ? { role: 'assistant', content: text }
        : { role: 'user', content: `<user_input>${text}</user_input>` },
    )
  }
  return out
}

export function deriveSessionTitle(firstUserMessage: string): string {
  const cleaned = firstUserMessage.replace(/\s+/g, ' ').trim()
  if (!cleaned) return 'New conversation'
  if (cleaned.length <= 52) return cleaned
  const sliced = cleaned.slice(0, 52)
  const lastSpace = sliced.lastIndexOf(' ')
  return `${(lastSpace > 24 ? sliced.slice(0, lastSpace) : sliced).trimEnd()}…`
}

export function sortAdvisorSessions(sessions: AdvisorSession[]): AdvisorSession[] {
  return [...sessions].sort((a, b) => {
    const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
    if (pinDiff !== 0) return pinDiff
    return b.updatedAt.localeCompare(a.updatedAt)
  })
}

export function filterAdvisorSessions(sessions: AdvisorSession[], query: string): AdvisorSession[] {
  const q = query.trim().toLowerCase()
  if (!q) return sortAdvisorSessions(sessions)
  return sortAdvisorSessions(
    sessions.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.messages.some((m) => m.text.toLowerCase().includes(q)),
    ),
  )
}

function sanitizeMessage(raw: unknown): AdvisorMessage | null {
  if (!raw || typeof raw !== 'object') return null
  const m = raw as Record<string, unknown>
  if ((m.role !== 'user' && m.role !== 'ai') || typeof m.text !== 'string' || m.isError === true) {
    return null
  }
  const scope = VALID_SCOPES.includes(m.scope as AdvisorScope) ? (m.scope as AdvisorScope) : undefined
  const focus = VALID_FOCUSES.includes(m.focus as AdvisorFocus) ? (m.focus as AdvisorFocus) : undefined
  const receipt = m.role === 'ai' ? sanitizeReceiptDraft(m.receipt) : undefined
  return {
    id: typeof m.id === 'string' && m.id ? m.id : makeId('msg'),
    role: m.role,
    text: m.text,
    createdAt: typeof m.createdAt === 'string' && m.createdAt ? m.createdAt : new Date().toISOString(),
    ...(typeof m.model === 'string' ? { model: m.model } : {}),
    ...(typeof m.matchedCount === 'number' && Number.isFinite(m.matchedCount)
      ? { matchedCount: m.matchedCount }
      : {}),
    ...(typeof m.evidencePreview === 'string' ? { evidencePreview: m.evidencePreview } : {}),
    ...(scope ? { scope } : {}),
    ...(focus ? { focus } : {}),
    ...(m.photo === true ? { photo: true } : {}),
    ...(receipt ? { receipt } : {}),
  }
}

function sanitizeSession(raw: unknown): AdvisorSession | null {
  if (!raw || typeof raw !== 'object') return null
  const s = raw as Record<string, unknown>
  if (typeof s.id !== 'string' || !s.id) return null
  const rawMsgs = Array.isArray(s.messages) ? s.messages : []
  const messages = rawMsgs
    .map(sanitizeMessage)
    .filter((m): m is AdvisorMessage => m !== null)
    .slice(-MAX_MESSAGES_PER_SESSION)
  const now = new Date().toISOString()
  return {
    id: s.id,
    title: typeof s.title === 'string' && s.title.trim() ? s.title.trim().slice(0, 80) : 'New conversation',
    createdAt: typeof s.createdAt === 'string' && s.createdAt ? s.createdAt : now,
    updatedAt: typeof s.updatedAt === 'string' && s.updatedAt ? s.updatedAt : now,
    pinned: Boolean(s.pinned),
    scope: VALID_SCOPES.includes(s.scope as AdvisorScope) ? (s.scope as AdvisorScope) : 'all_time',
    focus: VALID_FOCUSES.includes(s.focus as AdvisorFocus) ? (s.focus as AdvisorFocus) : 'general',
    messages,
  }
}

function migrateLegacySession(): AdvisorSession | null {
  if (typeof sessionStorage === 'undefined') return null
  try {
    const raw = sessionStorage.getItem(LEGACY_ADVISOR_SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed) || parsed.length === 0) return null
    const messages = parsed
      .map(sanitizeMessage)
      .filter((m): m is AdvisorMessage => m !== null)
      .slice(-MAX_MESSAGES_PER_SESSION)
    if (messages.length === 0) return null
    const firstUser = messages.find((m) => m.role === 'user')
    const now = new Date().toISOString()
    sessionStorage.removeItem(LEGACY_ADVISOR_SESSION_KEY)
    return {
      id: makeId('adv'),
      title: firstUser ? deriveSessionTitle(firstUser.text) : 'Previous conversation',
      createdAt: now,
      updatedAt: now,
      pinned: false,
      scope: 'all_time',
      focus: 'general',
      messages,
    }
  } catch {
    return null
  }
}

export function loadAdvisorSessions(): AdvisorSession[] {
  if (typeof localStorage === 'undefined') return []
  try {
    const raw = localStorage.getItem(ADVISOR_SESSIONS_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) {
        const clean = parsed
          .map(sanitizeSession)
          .filter((s): s is AdvisorSession => s !== null)
        return sortAdvisorSessions(clean).slice(0, MAX_ADVISOR_SESSIONS)
      }
    }
  } catch {
    // Ignore corrupt JSON
  }

  const migrated = migrateLegacySession()
  if (migrated) {
    saveAdvisorSessions([migrated])
    return [migrated]
  }
  return []
}

export function saveAdvisorSessions(sessions: AdvisorSession[]): void {
  if (typeof localStorage === 'undefined') return
  try {
    const trimmed = sortAdvisorSessions(sessions)
      .slice(0, MAX_ADVISOR_SESSIONS)
      .map((s) => ({
        ...s,
        messages: s.messages
          .filter((m) => !m.isError)
          .slice(-MAX_MESSAGES_PER_SESSION),
      }))
    localStorage.setItem(ADVISOR_SESSIONS_KEY, JSON.stringify(trimmed))
  } catch {
    // Ignore quota/security errors
  }
}

export function formatSessionMarkdown(session: AdvisorSession): string {
  const scopeText =
    session.scope === 'all_time'
      ? 'All-Time'
      : session.scope === 'this_year'
        ? 'This Year'
        : 'Selected Month'
  const header = [
    `# ${session.title}`,
    '',
    `- **Scope:** ${scopeText}`,
    `- **Focus:** ${session.focus}`,
    `- **Updated:** ${session.updatedAt.slice(0, 10)}`,
    '',
    '---',
    '',
  ].join('\n')

  const body = session.messages
    .filter((m) => !m.isError)
    .map((m) => `### ${m.role === 'user' ? 'You' : 'AI Financial Advisor'}\n\n${m.text}`)
    .join('\n\n---\n\n')

  return `${header}${body}\n`
}

export function buildFollowUpSuggestions(
  lastUserText: string,
  lastAiText: string,
  opts: { expensesOnly: boolean },
): string[] {
  const combined = `${lastUserText} ${lastAiText}`.toLowerCase()
  const out: string[] = []
  const add = (text: string) => {
    if (out.length < 3 && !out.includes(text)) out.push(text)
  }

  if (/\b(budget|over|limit|cut|trim|overspend)\b/.test(combined)) {
    add('Turn that into a specific weekly spending cap for me')
    add('Which recurring bills could I downgrade first?')
  }
  if (/\b(invest|portfolio|xirr|roi|allocation|bond|fd|stock)\b/.test(combined)) {
    add('Show my risk concentration and upcoming maturities')
    add(opts.expensesOnly ? 'Compare my holdings by total return' : 'How much extra can I safely invest monthly?')
  }
  if (/\b(debt|owe|owed|lent|loan|payoff|snowball|avalanche)\b/.test(combined)) {
    add('Compare Snowball vs Avalanche timeline for my numbers')
    add('Who should I follow up with first and for how much?')
  }
  if (/\b(year|202\d|trend|compare|history)\b/.test(combined)) {
    add('Which categories grew the fastest year-over-year?')
  }

  add('Give me a 3-step action plan for the next 30 days')
  add(
    opts.expensesOnly
      ? 'Where are the biggest discretionary leaks in my data?'
      : 'How would a 15% spending cut impact my yearly savings?',
  )
  add('What key blind spot should I watch out for?')

  return out.slice(0, 3)
}
