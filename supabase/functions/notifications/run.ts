// Decides who gets which summary today and sends it. The database and email
// calls come in through SummaryDeps, so tests/summary-email.test.ts can run it.
import {
  addDays, biggerSummariesNear, billDates, budgetUse, buildSummary, duePeriods, hasEnough, lastPeriod, monthPeriod, previousPeriod,
  type Bill, type Budget, type MoneyStats, type Period, type Profile, type Stats, type Summary, type SummaryInput, type SummaryKind,
} from './summary.ts'

export const DAILY_LIMIT = 70          // leaves room for sign-up and password emails (100 a day in all)
const STOP_AFTER_FAILURES = 5          // in a row: the email service is down or its limit is reached

export interface SummaryUser extends Profile {
  id: string
  email: string
  notify_weekly_digest: boolean
  notify_monthly_digest: boolean
  notify_year_end: boolean
}
export interface SummaryDeps {
  today: string
  users(): Promise<SummaryUser[]>
  /** `${user}|${kind}|${period start}` of everything that needs no more work */
  finished(since: string): Promise<Set<string>>
  stats(userId: string, period: Period): Promise<Stats>
  money(userId: string, period: Period): Promise<MoneyStats>
  budgets(userId: string): Promise<Budget[]>
  bills(userId: string): Promise<Bill[]>
  claim(userId: string, kind: SummaryKind, periodStart: string, limit: number): Promise<'claimed' | 'done' | 'full'>
  finish(userId: string, kind: SummaryKind, periodStart: string, status: 'sent' | 'failed'): Promise<void>
  send(user: SummaryUser, summary: Summary, key: string): Promise<void>
  outOfTime(): boolean
}

const wants = (u: SummaryUser, kind: SummaryKind) =>
  kind === 'weekly' ? u.notify_weekly_digest : kind === 'monthly' ? u.notify_monthly_digest : u.notify_year_end

export async function runSummaries(deps: SummaryDeps) {
  const result = { sent: 0, failed: 0, left_for_tomorrow: false }
  const due = duePeriods(deps.today)
  if (due.length === 0) return result

  const users = await deps.users()
  const finished = await deps.finished(due.reduce((min, d) => (d.period.from < min ? d.period.from : min), deps.today))
  let failuresInARow = 0

  const gets = async (user: SummaryUser, kind: SummaryKind, period: Period): Promise<boolean> => {
    if (!wants(user, kind)) return false
    // The year-end email has December in it
    if (kind === 'monthly' && period.from.slice(5, 7) === '12') {
      const year = Number(period.from.slice(0, 4))
      if (await gets(user, 'yearly', { from: `${year}-01-01`, to: `${year}-12-31` })) return false
    }
    return hasEnough(kind, await deps.stats(user.id, period), user)
  }

  for (const { kind, period } of due) {
    for (const user of users) {
      if (finished.has(`${user.id}|${kind}|${period.from}`)) continue
      if (deps.outOfTime() || failuresInARow >= STOP_AFTER_FAILURES) return { ...result, left_for_tomorrow: true }
      // One user's bad data or address must not stop everyone else
      let claimed = false
      try {
        if (!(await gets(user, kind, period))) continue
        if (kind === 'weekly') {
          let clash = false
          for (const b of biggerSummariesNear(period)) clash ||= await gets(user, b.kind, b.period)
          if (clash) continue
        }
        const summary = buildSummary(await load(deps, user, kind, period))
        const claim = await deps.claim(user.id, kind, period.from, DAILY_LIMIT)
        if (claim === 'full') return { ...result, left_for_tomorrow: true }
        if (claim === 'done') continue
        claimed = true
        await deps.send(user, summary, `${kind}-${period.from}-${user.id}`)
      } catch (err) {
        console.error(`${kind} summary failed for user ${user.id}:`, err)
        result.failed++
        if (claimed) {
          failuresInARow++
          await deps.finish(user.id, kind, period.from, 'failed').catch((e) => console.error('could not record a failure:', e))
        }
        continue
      }
      failuresInARow = 0
      result.sent++
      // Outside the try: a sent email must never be marked as failed
      await deps.finish(user.id, kind, period.from, 'sent').catch((e) => console.error('could not record a sent summary:', e))
    }
  }
  return result
}

/** Sends one account its latest summary now, marked as a test. Skips the send
 *  log and the email switches, so the real one still arrives on its day. */
export async function sendTestSummary(deps: SummaryDeps, userId: string, kind: SummaryKind) {
  const user = (await deps.users()).find((u) => u.id === userId)
  if (!user) return { sent: false, reason: 'no such account' }
  const period = lastPeriod(kind, deps.today)
  if (!hasEnough(kind, await deps.stats(user.id, period), user)) return { sent: false, reason: 'not enough entries', ...period }
  const summary = buildSummary(await load(deps, user, kind, period))
  await deps.send(user, { ...summary, subject: `Test: ${summary.subject}` }, `test-${crypto.randomUUID()}`)
  return { sent: true, ...period }
}

async function load(deps: SummaryDeps, user: SummaryUser, kind: SummaryKind, period: Period): Promise<SummaryInput> {
  const month = monthPeriod(period.to.slice(0, 7))
  const monthBefore = previousPeriod('monthly', month)
  const [stats, previous, budgets] = await Promise.all([
    deps.stats(user.id, period), deps.stats(user.id, previousPeriod(kind, period)), deps.budgets(user.id),
  ])
  const input: SummaryInput = { kind, period, profile: user, stats, previous, budgets: [] }
  if (budgets.length > 0 || kind === 'yearly') {
    const [now, before] = await Promise.all([
      kind === 'monthly' ? stats : deps.stats(user.id, { from: month.from, to: period.to }),
      kind === 'monthly' ? previous : deps.stats(user.id, monthBefore),
    ])
    input.budgets = budgetUse(budgets, now, before, month.from)
    if (kind === 'yearly') input.december = { stats: now, previous: before }
  }
  if (kind === 'yearly') input.money = await deps.money(user.id, period)
  if (kind === 'weekly') {
    const ahead = { from: addDays(period.to, 1), to: addDays(period.to, 7) }
    const [money, bills] = await Promise.all([deps.money(user.id, ahead), deps.bills(user.id)])
    input.money = money
    const falling = bills.map((b) => Number(b.amount) * billDates(b, ahead).length).filter((n) => n > 0)
    input.bills = {
      count: bills.reduce((n, b) => n + billDates(b, ahead).length, 0),
      total: falling.reduce((a, b) => a + b, 0),
    }
  }
  return input
}
