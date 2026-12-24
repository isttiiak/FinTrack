// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { useAuthStore } from '@/stores/authStore'
import { useAutoMaterializeRecurring, useMaterializeRecurring } from './useRecurring'

interface Rule { id: string; user_id: string; is_active: boolean; last_materialized_date: string | null; [key: string]: unknown }
interface RpcItem { rule_id: string; last_date: string | null; dates: string[] }

// In-memory stand-in for the two tables and the RPC. Every call resolves on a
// later tick, so overlapping materialize() calls interleave as two devices do.
const db = vi.hoisted(() => ({
  rules: [] as Rule[],
  transactions: [] as { id: string; txn_date: string }[],
  failRuleUpdate: false,
  failRpc: false,
  failDelete: false,
  nextId: 1,
}))

vi.mock('@/lib/supabase', () => {
  const later = <T,>(fn: () => T) => Promise.resolve().then(() => undefined).then(fn)
  const add = (txn_date: string) => {
    const row = { id: `t${db.nextId++}`, txn_date }
    db.transactions.push(row)
    return row
  }
  return {
    supabase: {
      from: (table: string) => ({
        select: () => ({
          eq: () => ({ eq: () => later(() => ({ data: db.rules.map((r) => ({ ...r })), error: null })) }),
        }),
        insert: (rows: { txn_date: string }[]) => ({
          select: () => later(() => ({ data: rows.map((r) => add(r.txn_date)), error: null })),
        }),
        update: (patch: Partial<Rule>) => ({
          eq: (_col: string, id: string) => later(() => {
            if (db.failRuleUpdate) return { error: { message: 'network' } }
            db.rules.filter((r) => r.id === id).forEach((r) => Object.assign(r, patch))
            return { error: null }
          }),
        }),
        delete: () => ({
          in: (_col: string, ids: string[]) => later(() => {
            if (db.failDelete) return { error: { message: 'network' } }
            if (table === 'transactions') db.transactions = db.transactions.filter((t) => !ids.includes(t.id))
            return { error: null }
          }),
        }),
      }),
      // Mirrors public.materialize_recurring_rules (migration 029)
      rpc: (_name: string, args: { p_items: RpcItem[] }) => later(() => {
        if (db.failRpc) return { data: null, error: { message: 'network' } }
        const ids: string[] = []
        for (const item of args.p_items) {
          const rule = db.rules.find((r) => r.id === item.rule_id)
          if (!rule || rule.last_materialized_date !== item.last_date) continue
          rule.last_materialized_date = item.dates[item.dates.length - 1]
          ids.push(...item.dates.map((d) => add(d).id))
        }
        return { data: ids, error: null }
      }),
    },
  }
})

function setup() {
  const qc = new QueryClient()
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  return renderHook(() => useMaterializeRecurring(), { wrapper }).result.current.materialize
}

describe('useMaterializeRecurring', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 24, 12) })
    useAuthStore.setState({ user: { id: 'u1' } as never })
    Object.assign(db, { transactions: [], failRuleUpdate: false, failRpc: false, failDelete: false, nextId: 1 })
    db.rules = [{
      id: 'r1', user_id: 'u1', category_id: 'c1', type: 'Expense', amount: 500, description: 'Internet',
      cadence: 'Monthly', start_date: '2026-10-05', end_date: null, payment_method: null, account: null,
      is_active: true, last_materialized_date: '2026-10-05',
    }]
    return () => { vi.useRealTimers() }
  })

  it('adds every due occurrence once', async () => {
    const result = await setup()()
    expect(result?.count).toBe(2)
    expect(db.transactions.map((t) => t.txn_date)).toEqual(['2026-11-05', '2026-12-05'])
    expect(await setup()()).toBeNull()
  })

  it('does not bring undone entries back the next time the app opens', async () => {
    const result = await setup()()
    await result!.undo()
    expect(db.transactions).toHaveLength(0)

    expect(await setup()()).toBeNull()
    expect(db.transactions).toHaveLength(0)
  })

  it('does not duplicate entries when two devices open together', async () => {
    const results = await Promise.all([setup()(), setup()()])
    expect(db.transactions).toHaveLength(2)
    expect(results.filter(Boolean)).toHaveLength(1)
  })

  it('does not duplicate entries after a failed save', async () => {
    db.failRuleUpdate = true
    db.failRpc = true
    await setup()().catch(() => null)
    db.failRuleUpdate = false
    db.failRpc = false
    await setup()()
    expect(db.transactions).toHaveLength(2)
  })

  it('reports a failed undo instead of pretending it worked', async () => {
    const result = await setup()()
    db.failDelete = true
    await expect(result!.undo()).rejects.toThrow()
    expect(db.transactions).toHaveLength(2)
  })
})

describe('useAutoMaterializeRecurring', () => {
  it('adds due entries once per day, however often the app comes back to the front', async () => {
    vi.setSystemTime(new Date(2026, 9, 6))
    const qc = new QueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    db.rules = [{ id: 'auto', user_id: 'u1', is_active: true, last_materialized_date: '2026-10-05', cadence: 'Weekly', start_date: '2026-10-05', end_date: null }]
    db.transactions = []
    renderHook(() => useAutoMaterializeRecurring(), { wrapper })
    await new Promise((r) => setTimeout(r, 20))
    expect(db.transactions).toEqual([])

    vi.setSystemTime(new Date(2026, 9, 12))
    document.dispatchEvent(new Event('visibilitychange'))
    document.dispatchEvent(new Event('visibilitychange'))
    await waitFor(() => expect(db.transactions.map((t) => t.txn_date)).toEqual(['2026-10-12']))
  })
})
