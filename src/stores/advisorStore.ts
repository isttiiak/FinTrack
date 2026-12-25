import { create } from 'zustand'
import {
  createAdvisorSession,
  deriveSessionTitle,
  loadAdvisorSessions,
  saveAdvisorSessions,
  sortAdvisorSessions,
  type AdvisorFocus,
  type AdvisorMessage,
  type AdvisorSession,
} from '@/lib/advisorSessions'
import type { AdvisorScope } from '@/lib/aiAdvisorContext'

interface AdvisorStoreState {
  sessions: AdvisorSession[]
  activeSessionId: string
  ensureInitialized: () => void
  newSession: (opts?: { scope?: AdvisorScope; focus?: AdvisorFocus }) => string
  selectSession: (id: string) => void
  renameSession: (id: string, title: string) => void
  togglePinSession: (id: string) => void
  deleteSession: (id: string) => void
  clearSessionMessages: (id: string) => void
  updateSessionMeta: (id: string, patch: { scope?: AdvisorScope; focus?: AdvisorFocus }) => void
  appendMessage: (sessionId: string, msg: AdvisorMessage) => void
  updateLastAiMessage: (
    sessionId: string,
    updater: (msg: AdvisorMessage) => AdvisorMessage,
    opts?: { persist?: boolean },
  ) => void
  updateMessage: (sessionId: string, messageId: string, patch: Partial<AdvisorMessage>) => void
  removeMessagesFrom: (sessionId: string, messageId: string) => void
  resetAll: () => void
}

function getInitialState(): { sessions: AdvisorSession[]; activeSessionId: string } {
  const loaded = loadAdvisorSessions()
  if (loaded.length > 0) {
    return { sessions: loaded, activeSessionId: loaded[0].id }
  }
  const fresh = createAdvisorSession()
  return { sessions: [fresh], activeSessionId: fresh.id }
}

const initial = getInitialState()

export const useAdvisorStore = create<AdvisorStoreState>((set, get) => ({
  sessions: initial.sessions,
  activeSessionId: initial.activeSessionId,

  ensureInitialized: () => {
    const { sessions, activeSessionId } = get()
    if (sessions.length === 0) {
      const fresh = createAdvisorSession()
      saveAdvisorSessions([fresh])
      set({ sessions: [fresh], activeSessionId: fresh.id })
    } else if (!sessions.some((s) => s.id === activeSessionId)) {
      set({ activeSessionId: sessions[0].id })
    }
  },

  newSession: (opts) => {
    const current = get().sessions
    // Reuse an already-empty active conversation if it matches requested options
    const existingEmpty = current.find(
      (s) => s.id === get().activeSessionId && s.messages.length === 0,
    )
    if (existingEmpty) {
      if (opts?.scope || opts?.focus) {
        const next = current.map((s) =>
          s.id === existingEmpty.id
            ? {
                ...s,
                scope: opts.scope ?? s.scope,
                focus: opts.focus ?? s.focus,
              }
            : s,
        )
        saveAdvisorSessions(next)
        set({ sessions: next })
      }
      return existingEmpty.id
    }
    const fresh = createAdvisorSession(opts)
    const next = sortAdvisorSessions([fresh, ...current])
    saveAdvisorSessions(next)
    set({ sessions: next, activeSessionId: fresh.id })
    return fresh.id
  },

  selectSession: (id) => {
    if (get().sessions.some((s) => s.id === id)) {
      set({ activeSessionId: id })
    }
  },

  renameSession: (id, title) => {
    const clean = title.replace(/\s+/g, ' ').trim().slice(0, 80)
    if (!clean) return
    const next = get().sessions.map((s) =>
      s.id === id ? { ...s, title: clean } : s,
    )
    saveAdvisorSessions(next)
    set({ sessions: next })
  },

  togglePinSession: (id) => {
    const next = sortAdvisorSessions(
      get().sessions.map((s) =>
        s.id === id ? { ...s, pinned: !s.pinned } : s,
      ),
    )
    saveAdvisorSessions(next)
    set({ sessions: next })
  },

  deleteSession: (id) => {
    const remaining = get().sessions.filter((s) => s.id !== id)
    if (remaining.length === 0) {
      const fresh = createAdvisorSession()
      saveAdvisorSessions([fresh])
      set({ sessions: [fresh], activeSessionId: fresh.id })
      return
    }
    const nextActive = get().activeSessionId === id ? remaining[0].id : get().activeSessionId
    saveAdvisorSessions(remaining)
    set({ sessions: remaining, activeSessionId: nextActive })
  },

  clearSessionMessages: (id) => {
    const now = new Date().toISOString()
    const next = get().sessions.map((s) =>
      s.id === id
        ? { ...s, title: 'New conversation', messages: [], updatedAt: now }
        : s,
    )
    saveAdvisorSessions(next)
    set({ sessions: next })
  },

  updateSessionMeta: (id, patch) => {
    const next = get().sessions.map((s) =>
      s.id === id
        ? {
            ...s,
            ...(patch.scope ? { scope: patch.scope } : {}),
            ...(patch.focus ? { focus: patch.focus } : {}),
          }
        : s,
    )
    saveAdvisorSessions(next)
    set({ sessions: next })
  },

  appendMessage: (sessionId, msg) => {
    const now = new Date().toISOString()
    const next = sortAdvisorSessions(
      get().sessions.map((s) => {
        if (s.id !== sessionId) return s
        const isFirstUser = msg.role === 'user' && !s.messages.some((m) => m.role === 'user')
        const title =
          isFirstUser && s.title === 'New conversation'
            ? deriveSessionTitle(msg.text)
            : s.title
        return {
          ...s,
          title,
          updatedAt: now,
          messages: [...s.messages, msg],
        }
      }),
    )
    if (!msg.isError) saveAdvisorSessions(next)
    set({ sessions: next })
  },

  updateLastAiMessage: (sessionId, updater, opts) => {
    const persist = opts?.persist !== false
    const now = new Date().toISOString()
    const next = get().sessions.map((s) => {
      if (s.id !== sessionId) return s
      const idx = s.messages.length - 1
      if (idx < 0 || s.messages[idx].role !== 'ai') return s
      const updated = updater(s.messages[idx])
      return {
        ...s,
        updatedAt: now,
        messages: [...s.messages.slice(0, idx), updated],
      }
    })
    if (persist) saveAdvisorSessions(next)
    set({ sessions: next })
  },

  updateMessage: (sessionId, messageId, patch) => {
    const next = get().sessions.map((s) =>
      s.id === sessionId
        ? { ...s, messages: s.messages.map((m) => (m.id === messageId ? { ...m, ...patch } : m)) }
        : s,
    )
    saveAdvisorSessions(next)
    set({ sessions: next })
  },

  removeMessagesFrom: (sessionId, messageId) => {
    const next = get().sessions.map((s) => {
      if (s.id !== sessionId) return s
      const idx = s.messages.findIndex((m) => m.id === messageId)
      if (idx === -1) return s
      return { ...s, messages: s.messages.slice(0, idx) }
    })
    saveAdvisorSessions(next)
    set({ sessions: next })
  },

  resetAll: () => {
    const loaded = loadAdvisorSessions()
    if (loaded.length > 0) {
      set({ sessions: loaded, activeSessionId: loaded[0].id })
    } else {
      const fresh = createAdvisorSession()
      set({ sessions: [fresh], activeSessionId: fresh.id })
    }
  },
}))
