import { describe, expect, it, vi } from 'vitest'
import {
  biggerSummariesNear, billDates, budgetUse, buildSummary, duePeriods, hasEnough,
  type Stats, type SummaryInput,
} from '../supabase/functions/notifications/summary.ts'
import { renderHtml, renderText } from '../supabase/functions/notifications/render.ts'
import { DAILY_LIMIT, runSummaries, sendTestSummary, type SummaryDeps, type SummaryUser } from '../supabase/functions/notifications/run.ts'
import { generateOccurrences } from '../src/lib/recurring'
import { parseDate } from '../src/lib/utils'

const stats = (over: Partial<Stats> = {}): Stats => ({
  entries: 12, expense_entries: 11, spend_days: 6, income: 0, spent: 1000, regular: 1000, first_entry: '2025-01-01',
  categories: [{ id: 'f', name: 'Food', spent: 600, regular: 600 }, { id: 't', name: 'Transport', spent: 400, regular: 400 }],
  top_day: { date: '2026-11-05', amount: 300 }, largest: { category: 'Food', amount: 150 }, months: [], ...over,
})
const input = (over: Partial<SummaryInput> = {}): SummaryInput => ({
  kind: 'monthly', period: { from: '2026-11-01', to: '2026-11-30' },
  profile: { currency: 'BDT', transaction_mode: 'both', email_hide_amounts: false },
  stats: stats(), previous: stats(), budgets: [], ...over,
})
const text = (i: SummaryInput) => renderText(buildSummary(i), 'https://app.test')
const kinds = (day: string) => duePeriods(day).map((d) => d.kind)

describe('when summaries are due', () => {
  it('weeks run Monday to Sunday, across New Year too', () => {
    expect(duePeriods('2027-01-04').find((d) => d.kind === 'weekly')?.period).toEqual({ from: '2026-12-28', to: '2027-01-03' })
  })
  it('sends the year first, then the month, then the week', () => {
    expect(kinds('2028-01-03')).toEqual(['yearly', 'monthly', 'weekly'])
    expect(duePeriods('2028-01-03')[0].period).toEqual({ from: '2027-01-01', to: '2027-12-31' })
  })
  it('sends nothing early, and drops a week that is more than 2 days late', () => {
    expect(kinds('2027-01-01')).toEqual([])
    expect(kinds('2026-12-16')).toEqual(['weekly'])
    expect(kinds('2026-12-17')).toEqual([])
    expect(kinds('2026-12-02')).toEqual(['monthly', 'weekly'])
  })
  it('knows which weeks clash with a bigger summary', () => {
    const near = (from: string, to: string) => biggerSummariesNear({ from, to }).map((b) => b.kind)
    expect(near('2026-12-28', '2027-01-03')).toEqual(['monthly', 'yearly']) // Monday 4 January
    expect(near('2026-11-23', '2026-11-29')).toEqual(['monthly'])           // Monday 30 November, month due Wednesday
    expect(near('2026-12-14', '2026-12-20')).toEqual([])
  })
})

describe('who gets one', () => {
  it('needs 5 expenses on 3 days for a week, and 3 entries for a month', () => {
    const both = { transaction_mode: 'both' }
    expect(hasEnough('weekly', stats({ expense_entries: 5, spend_days: 3 }), both)).toBe(true)
    expect(hasEnough('weekly', stats({ expense_entries: 9, spend_days: 2 }), both)).toBe(false)
    expect(hasEnough('weekly', stats({ expense_entries: 4, spend_days: 4 }), both)).toBe(false)
    expect(hasEnough('monthly', stats({ entries: 3, expense_entries: 0 }), both)).toBe(true)
    expect(hasEnough('monthly', stats({ entries: 3, expense_entries: 0 }), { transaction_mode: 'expenses_only' })).toBe(false)
  })
})

describe('income', () => {
  it('is never mentioned to someone who tracks only expenses', () => {
    const profile = { currency: 'BDT', transaction_mode: 'expenses_only', email_hide_amounts: false }
    for (const kind of ['weekly', 'monthly', 'yearly'] as const) {
      expect(text(input({ kind, profile, stats: stats({ income: 500 }) }))).not.toMatch(/income|left over|earned/i)
    }
  })
  it('is not shown as zero when none was added', () => {
    const out = text(input())
    expect(out).toContain('No income was added this month.')
    expect(out).not.toMatch(/Income: |Left over/)
  })
  it('shows what is left, or the overspend', () => {
    expect(text(input({ stats: stats({ income: 4000 }) }))).toMatch(/Income: ৳4,000[^]*Left over: ৳3,000[^]*You kept 75% of your income/)
    expect(text(input({ stats: stats({ income: 400 }) }))).toMatch(/Spent more than earned: ৳600/)
  })
  it('a month with only income has no spending lines', () => {
    const out = text(input({ stats: stats({ income: 400, spent: 0, regular: 0, categories: [], top_day: null, largest: null, spend_days: 0 }) }))
    expect(out).toContain('Income: ৳400')
    expect(out).not.toMatch(/Spent|Where it went|no spending|NaN/)
  })
})

describe('comparisons', () => {
  it('uses a percentage, or the difference when the earlier amount was tiny', () => {
    expect(text(input({ previous: stats({ regular: 800, spent: 800 }) }))).toContain('That is 25% more than the month before.')
    expect(text(input({ previous: stats({ regular: 10, spent: 10 }) }))).toContain('That is ৳990 more than the month before.')
  })
  it('says nothing without a proper earlier period', () => {
    expect(text(input({ stats: stats({ first_entry: '2026-10-20' }) }))).not.toContain('the month before')
    expect(text(input({ previous: stats({ regular: 0, spent: 0 }) }))).not.toContain('the month before')
  })
  it('keeps events out of it', () => {
    const out = text(input({ stats: stats({ spent: 5000 }) }))
    expect(out).toContain('Everyday spending was about the same as the month before.')
    expect(out).toContain('Trips and events: ৳4,000, 80% of your spending.')
  })
  it('points out one large purchase', () => {
    expect(text(input({ stats: stats({ largest: { category: 'Shopping', amount: 700 } }) }))).toContain('One purchase in Shopping (৳700) was 70% of the month\'s spending. Without it, the average is ৳10 a day.')
    const week = stats({ spent: 1500, largest: { category: 'Shopping', amount: 700 } })
    expect(text(input({ kind: 'weekly', period: { from: '2026-11-02', to: '2026-11-08' }, stats: week }))).toContain('was 70% of the week\'s everyday spending.')
  })
})

describe('budgets and bills', () => {
  const budget = { category_id: 'f', monthly_limit: 500, rollover: true, created_at: '2026-01-01T00:00:00Z', name: 'Food' }
  it('rolls over like the app, and skips budgets made later', () => {
    const last = stats({ categories: [{ id: 'f', name: 'Food', spent: 300, regular: 300 }] })
    expect(budgetUse([budget], stats(), last, '2026-11-01')).toEqual([{ name: 'Food', spent: 600, limit: 700, pct: 86 }])
    expect(budgetUse([{ ...budget, created_at: '2026-12-01T00:00:00Z' }], stats(), last, '2026-11-01')).toEqual([])
  })
  it('finds the same bill dates as the app', () => {
    const from = '2027-02-01', to = '2028-03-31'
    for (const cadence of ['Weekly', 'Monthly', 'Yearly'] as const) {
      for (const start_date of ['2024-02-29', '2026-01-31', '2027-06-15']) {
        for (const end_date of [null, '2027-09-30']) {
          expect(billDates({ cadence, start_date, end_date, amount: 1 }, { from, to }))
            .toEqual(generateOccurrences({ cadence, start_date, end_date }, parseDate(from), parseDate(to)))
        }
      }
    }
  })
})

describe('year-end', () => {
  const year = (over: Partial<SummaryInput> = {}) => input({
    kind: 'yearly', period: { from: '2026-01-01', to: '2026-12-31' }, budgets: [{ name: 'Food', spent: 600, limit: 500, pct: 120 }],
    stats: stats({ income: 9000, months: [{ month: '2026-10', spent: 200 }, { month: '2026-11', spent: 500 }, { month: '2026-12', spent: 300 }] }),
    money: { lent: 50, owed: 0, returns: 20, collect: 0, collect_count: 0, pay: 0, pay_count: 0 },
    december: { stats: stats({ spent: 300, regular: 300 }), previous: stats({ regular: 500, spent: 500 }) }, ...over,
  })
  it('covers the year and December', () => {
    const out = text(year())
    expect(out).toContain('Highest: November. Lowest: October.')
    expect(out).toContain('40% less than November')
    expect(out).toContain('Budgets in December')
    expect(out).toContain('Still owed to you: ৳50')
    expect(out).not.toContain('You still owe')
  })
  it('says when the first entry was later in the year', () => {
    expect(text(year({ stats: stats({ first_entry: '2026-10-04' }) }))).toContain('Since your first entry in October')
  })
})

it('hidden amounts never appear, in any email', () => {
  const profile = { currency: 'GBP', transaction_mode: 'both', email_hide_amounts: true }
  const money = { lent: 777, owed: 777, returns: 777, collect: 777, collect_count: 1, pay: 777, pay_count: 2 }
  const s = stats({ income: 7770, spent: 1777, largest: { category: 'Food', amount: 777 }, months: [{ month: '2026-10', spent: 777 }, { month: '2026-11', spent: 1777 }, { month: '2026-12', spent: 1777 }] })
  for (const kind of ['weekly', 'monthly', 'yearly'] as const) {
    for (const regular of [10, 800]) {
      const summary = buildSummary(input({
        kind, profile, stats: s, previous: stats({ regular, categories: [] }), money, bills: { count: 1, total: 777 },
        budgets: [{ name: 'Food', spent: 1777, limit: 777, pct: 229 }], december: { stats: s, previous: stats({ regular }) },
      }))
      const out = renderHtml(summary, 'https://app.test') + renderText(summary, 'https://app.test')
      expect(out).not.toMatch(/£|৳|777|1,000/)
      expect(out).toContain('Food')
    }
  }
})

it('category names cannot add HTML', () => {
  const html = renderHtml(buildSummary(input({ stats: stats({ categories: [{ id: 'x', name: '<img src=x>', spent: 1000, regular: 1000 }] }) })), 'https://app.test')
  expect(html.match(/<img[^>]*src="?[^" >]*/g)).toEqual([expect.stringContaining('https://app.test/pwa-192.png')]) // only our logo
  expect(html).toContain('&lt;img')
})

describe('sending', () => {
  const user = (id: string, over: Partial<SummaryUser> = {}): SummaryUser => ({
    id, email: `${id}@example.com`, currency: 'BDT', transaction_mode: 'both', email_hide_amounts: false,
    notify_weekly_digest: true, notify_monthly_digest: true, notify_year_end: true, ...over,
  })
  /** Runs one day after another against the same log */
  function world(users: SummaryUser[], over: Partial<SummaryDeps> = {}) {
    const log = new Map<string, { status: string; attempts: number; day: string }>()
    const sent: string[] = []
    const deps = (today: string): SummaryDeps => ({
      today, outOfTime: () => false,
      users: async () => users,
      finished: async () => new Set([...log].filter(([, r]) => r.status !== 'failed').map(([k]) => k)),
      stats: async () => stats(),
      money: async () => ({ lent: 0, owed: 0, returns: 0, collect: 0, collect_count: 0, pay: 0, pay_count: 0 }),
      budgets: async () => [], bills: async () => [],
      claim: async (id, kind, start, limit) => {
        const key = `${id}|${kind}|${start}`
        const row = log.get(key)
        if (row && (row.status !== 'failed' || row.attempts >= 3)) return 'done'
        if ([...log.values()].filter((r) => r.day === today).length >= limit) return 'full'
        log.set(key, { status: 'sending', attempts: (row?.attempts ?? 0) + 1, day: today })
        return 'claimed'
      },
      finish: async (id, kind, start, status) => { log.get(`${id}|${kind}|${start}`)!.status = status },
      send: async (u, summary) => { sent.push(`${today} ${u.id} ${summary.subject}`) },
      ...over,
    })
    return { run: (today: string) => runSummaries(deps(today)), deps, sent, log }
  }
  const days = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `2027-01-${String(from + i).padStart(2, '0')}`)

  it('one email at New Year, and the next weekly a week later', async () => {
    const w = world([user('a'), user('noyear', { notify_year_end: false }), user('none', { notify_year_end: false, notify_monthly_digest: false })])
    for (const day of days(1, 11)) { await w.run(day); await w.run(day) }
    expect(w.sent).toEqual([
      '2027-01-02 noyear Your December 2026 summary',
      '2027-01-03 a Your 2026 summary',
      '2027-01-04 none Your week: 28 December to 3 January',
      '2027-01-11 a Your week: 4 to 10 January',
      '2027-01-11 noyear Your week: 4 to 10 January',
      '2027-01-11 none Your week: 4 to 10 January',
    ])
  })
  it('a test goes to one account only, and leaves the real one to come', async () => {
    const w = world([user('a'), user('b', { notify_weekly_digest: false })])
    const day = '2026-12-26'
    expect(await sendTestSummary(w.deps(day), 'b', 'weekly')).toEqual({ sent: true, from: '2026-12-14', to: '2026-12-20' })
    expect(await sendTestSummary(w.deps(day), 'b', 'monthly')).toMatchObject({ from: '2026-11-01', to: '2026-11-30' })
    expect(await sendTestSummary(w.deps(day), 'b', 'yearly')).toMatchObject({ from: '2025-01-01', to: '2025-12-31' })
    expect(await sendTestSummary(w.deps(day), 'nobody', 'weekly')).toMatchObject({ sent: false })
    expect(w.sent).toHaveLength(3)
    expect(w.sent[0]).toBe(`${day} b Test: Your week: 14 to 20 December`)
    expect(w.log.size).toBe(0)

    const quiet = world([user('a')], { stats: async () => stats({ expense_entries: 1, spend_days: 1 }) })
    expect(await sendTestSummary(quiet.deps(day), 'a', 'weekly')).toMatchObject({ sent: false, reason: 'not enough entries' })
    expect(quiet.sent).toEqual([])
  })
  it('stops at the daily limit and carries on the next day', async () => {
    const w = world(Array.from({ length: DAILY_LIMIT + 5 }, (_, i) => user(`u${i}`)))
    expect(await w.run('2026-11-02')).toEqual({ sent: DAILY_LIMIT, failed: 0, left_for_tomorrow: true })
    expect(await w.run('2026-11-03')).toMatchObject({ sent: 5 })
    expect(new Set(w.sent.map((s) => s.split(' ')[1])).size).toBe(DAILY_LIMIT + 5)
  })
  it('retries a failure at most three times and goes on with the others', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const tries: string[] = []
    const w = world([user('bad'), user('good')], { send: async (u) => { tries.push(u.id); if (u.id === 'bad') throw new Error('no') } })
    for (const day of ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05']) await w.run(day)
    expect(tries.filter((t) => t === 'bad')).toHaveLength(3)
    expect(tries.filter((t) => t === 'good')).toHaveLength(1)
  })
  it('gives up for the day when every email fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const w = world(Array.from({ length: 20 }, (_, i) => user(`u${i}`)), { send: async () => { throw new Error('limit') } })
    expect(await w.run('2026-11-02')).toEqual({ sent: 0, failed: 5, left_for_tomorrow: true })
  })
})
