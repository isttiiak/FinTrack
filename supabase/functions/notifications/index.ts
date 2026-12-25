// Supabase Edge Function — budget alerts and weekly/monthly/year-end summaries.
//
// Deployed manually, and it MUST be with JWT verification off:
//   supabase functions deploy notifications --project-ref <your-project-ref> --no-verify-jwt
// pg_cron sends the CRON_SECRET as its bearer token, not a Supabase JWT, so
// with verification on the gateway rejects every scheduled call (401) before
// this code runs. The function checks CRON_SECRET itself (see the handler).
// Two daily pg_cron jobs call it: ?type=budget (005) and ?type=summaries (039,
// which must be applied before this version is deployed). What is due today is
// worked out in summary.ts, and who gets it in run.ts. To email one account its
// latest summary now, marked as a test, run this in the SQL editor. It accepts
// weekly, monthly or yearly; &date=YYYY-MM-DD picks an earlier one:
//   select private.send_notification_job('test&kind=weekly&user=<profile id>');
// The answer is in net._http_response. Runs on Deno, so it
// can't import from src/; budget and bill rules are repeated here and a test
// compares the bill dates with the app's.
//
// Required secrets (set via `supabase secrets set`):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY — service-role client, bypasses RLS
//   RESEND_API_KEY, RESEND_FROM_EMAIL       — outbound email
//   CRON_SECRET                             — bearer token checked below
// Optional:
//   APP_URL — where links in emails go. Self-hosters: set it to your own address
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { escapeHtml, formatMoney } from './format.ts'
import { brandHeader, renderHtml, renderText } from './render.ts'
import { runSummaries, sendTestSummary, type SummaryDeps, type SummaryUser } from './run.ts'
import type { Bill, Budget, SummaryKind } from './summary.ts'

// Provided by Supabase's runtime
declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void }

const SUPABASE_URL          = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE_ROLE_KEY      = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const RESEND_API_KEY        = Deno.env.get('RESEND_API_KEY') ?? ''
const RESEND_FROM_EMAIL     = Deno.env.get('RESEND_FROM_EMAIL') ?? 'Pencekeep <notifications@resend.dev>'
const CRON_SECRET           = Deno.env.get('CRON_SECRET') ?? ''
const APP_URL               = (Deno.env.get('APP_URL') || 'https://pencekeep.bustandeen.com').replace(/\/+$/, '')

// 'YYYY-MM' → first and last day of the month before it.
function previousMonthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number)
  const prevY = m === 1 ? y - 1 : y
  const prevM = m === 1 ? 12 : m - 1
  const last = new Date(Date.UTC(prevY, prevM, 0)).getUTCDate()
  const mm = String(prevM).padStart(2, '0')
  return { from: `${prevY}-${mm}-01`, to: `${prevY}-${mm}-${String(last).padStart(2, '0')}` }
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10)
}

function sanitizeSubject(s: string): string {
  return s.replace(/[\r\n]+/g, ' ').trim()
}

async function verifyBearerToken(authHeader: string | null, expectedSecret: string): Promise<boolean> {
  if (!authHeader || !expectedSecret) return false
  const encoder = new TextEncoder()
  const actualDigest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', encoder.encode(authHeader)),
  )
  const expectedDigest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', encoder.encode(`Bearer ${expectedSecret}`)),
  )
  let diff = 0
  for (let i = 0; i < actualDigest.length; i++) {
    diff |= actualDigest[i] ^ expectedDigest[i]
  }
  return diff === 0
}

async function sendEmail(to: string, subject: string, html: string, extra: { text?: string; key?: string } = {}) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${RESEND_API_KEY}`,
      // Resend ignores a repeat with the same key for 24 hours
      ...(extra.key ? { 'Idempotency-Key': extra.key } : {}),
    },
    body: JSON.stringify({
      from: RESEND_FROM_EMAIL, to, subject: sanitizeSubject(subject), html, text: extra.text,
      headers: { 'List-Unsubscribe': `<${APP_URL}/settings#emails>` },
    }),
  })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new Error(`Resend error (HTTP ${res.status}): ${body}`)
  }
}

const HEADER = brandHeader(APP_URL)
const FOOTER = `<p>The Pencekeep Team</p>
<p style="font-size:12px;color:#5d6b62"><a href="${escapeHtml(APP_URL)}/settings#emails" style="color:#5d6b62">Turn off this email or hide amounts</a></p>`

// ── Budget-exceeded alerts ──────────────────────────────────────────────────
async function runBudgetAlerts(supabase: SupabaseClient) {
  const currentMonth = todayISO().slice(0, 7) // 'YYYY-MM'
  const monthStart = `${currentMonth}-01`

  const { data: users, error: usersErr } = await supabase
    .from('profiles').select('id, email, currency, email_hide_amounts').eq('notify_budget_alerts', true).is('deleted_at', null)
  if (usersErr) throw usersErr

  let sent = 0
  let failed = 0
  for (const user of users ?? []) {
    const hide = Boolean(user.email_hide_amounts)
    const { data: budgets } = await supabase
      .from('budget_limits')
      .select('*, category:categories(name)')
      .eq('user_id', user.id)
    if (!budgets?.length) continue

    const { data: txns } = await supabase
      .from('transactions')
      .select('category_id, amount, type')
      .eq('user_id', user.id)
      .eq('type', 'Expense')
      .gte('txn_date', monthStart)
    const spentByCategory = new Map<string, number>()
    for (const t of txns ?? []) {
      spentByCategory.set(t.category_id, (spentByCategory.get(t.category_id) ?? 0) + Number(t.amount))
    }

    // Opt-in rollover (017_budget_rollover.sql): last month's unspent part of
    // the base limit is added to this month's — same rule as the app's
    // src/lib/budgetRollover.ts, so the email agrees with what the user sees.
    const lastMonthSpent = new Map<string, number>()
    const rolling = budgets.filter((b) => b.rollover && String(b.created_at).slice(0, 10) < monthStart)
    if (rolling.length > 0) {
      const { from, to } = previousMonthRange(currentMonth)
      const { data: prev } = await supabase
        .from('transactions')
        .select('category_id, amount')
        .eq('user_id', user.id)
        .eq('type', 'Expense')
        .in('category_id', rolling.map((b) => b.category_id))
        .gte('txn_date', from)
        .lte('txn_date', to)
      for (const t of prev ?? []) {
        lastMonthSpent.set(t.category_id, (lastMonthSpent.get(t.category_id) ?? 0) + Number(t.amount))
      }
    }

    for (const b of budgets) {
      const spent = spentByCategory.get(b.category_id) ?? 0
      const base = Number(b.monthly_limit)
      const carry = rolling.includes(b) ? Math.max(0, base - (lastMonthSpent.get(b.category_id) ?? 0)) : 0
      const limit = base + carry
      if (spent < limit) continue

      const { data: existing } = await supabase
        .from('budget_alert_log')
        .select('id')
        .eq('user_id', user.id).eq('category_id', b.category_id).eq('alert_month', currentMonth)
        .maybeSingle()
      if (existing) continue

      const categoryName = (b.category as unknown as { name: string } | null)?.name ?? 'a category'
      const categoryNameHtml = escapeHtml(categoryName)
      // A failed send for one user (e.g. Resend sandbox restrictions, a bad
      // address) must not abort the loop for everyone else.
      try {
        await sendEmail(
          user.email,
          `Budget exceeded: ${categoryName}`,
          `${HEADER}<p>${hide
            ? `Your spending on <strong>${categoryNameHtml}</strong> has reached its budget this month.`
            : `You've spent <strong>${formatMoney(spent, user.currency)}</strong> on <strong>${categoryNameHtml}</strong> this month, over your ${formatMoney(limit, user.currency)} budget${carry > 0 ? ` (including ${formatMoney(carry, user.currency)} rolled over from last month)` : ''}.`}</p>
           ${FOOTER}`,
        )
        await supabase.from('budget_alert_log').insert({ user_id: user.id, category_id: b.category_id, alert_month: currentMonth })
        sent++
      } catch (err) {
        console.error(`budget alert failed for user ${user.id}:`, err)
        failed++
      }
    }

    // Active event budget threshold alerts (80% warning / 100% exceeded)
    const { data: activeEvents } = await supabase
      .from('events')
      .select('id, name, budget')
      .eq('user_id', user.id)
      .eq('status', 'active')
      .gt('budget', 0)

    if (activeEvents?.length) {
      const eventIds = activeEvents.map((ev) => ev.id)
      const { data: evTxns } = await supabase
        .from('transactions')
        .select('event_id, amount')
        .eq('user_id', user.id)
        .eq('type', 'Expense')
        .in('event_id', eventIds)

      const spentByEvent = new Map<string, number>()
      for (const t of evTxns ?? []) {
        if (!t.event_id) continue
        spentByEvent.set(t.event_id, (spentByEvent.get(t.event_id) ?? 0) + Number(t.amount))
      }

      for (const ev of activeEvents) {
        const budget = Number(ev.budget)
        if (!Number.isFinite(budget) || budget <= 0) continue
        const spent = spentByEvent.get(ev.id) ?? 0
        const threshold = spent >= budget ? 100 : spent >= budget * 0.8 ? 80 : null
        if (!threshold) continue

        const { data: existingEvAlert, error: logErr } = await supabase
          .from('event_budget_alert_log')
          .select('id')
          .eq('user_id', user.id)
          .eq('event_id', ev.id)
          .eq('threshold', threshold)
          .maybeSingle()
        if (logErr || existingEvAlert) continue

        const pct = Math.round((spent / budget) * 100)
        const eventNameHtml = escapeHtml(String(ev.name))
        const subject = threshold === 100
          ? `Event budget exceeded: ${ev.name}`
          : `Event budget warning (${pct}%): ${ev.name}`
        const of = hide ? `${pct}% of its budget` : `${formatMoney(spent, user.currency)}</strong> (${pct}% of its ${formatMoney(budget, user.currency)} budget)<strong>`
        const body = `${HEADER}<p>Your event <strong>${eventNameHtml}</strong> ${threshold === 100 ? 'has reached' : 'is at'} <strong>${of}</strong>.</p>${FOOTER}`

        try {
          await sendEmail(user.email, subject, body)
          await supabase.from('event_budget_alert_log').insert({
            user_id: user.id,
            event_id: ev.id,
            threshold,
          })
          sent++
        } catch (err) {
          console.error(`event budget alert failed for user ${user.id}:`, err)
          failed++
        }
      }
    }
  }
  return { sent, failed }
}

// ── Summaries ────────────────────────────────────────────────────────────────
// The API returns at most 1,000 rows at a time
async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999)
    if (error) throw error
    rows.push(...(data as T[]))
    if ((data as T[]).length < 1000) return rows
  }
}

function summaryDeps(supabase: SupabaseClient, today = todayISO()): SummaryDeps {
  const started = Date.now()
  const rpc = async (name: string, args: Record<string, unknown>) => {
    const { data, error } = await supabase.rpc(name, args)
    if (error) throw error
    return data
  }
  return {
    today,
    // The function is stopped after 150 seconds; the rest goes out tomorrow
    outOfTime: () => Date.now() - started > 100_000,
    users: () => allRows<SummaryUser>((from, to) => supabase
      .from('profiles')
      .select('id, email, currency, transaction_mode, email_hide_amounts, notify_weekly_digest, notify_monthly_digest, notify_year_end')
      .is('deleted_at', null).order('id').range(from, to)),
    finished: async (since) => {
      const rows = await allRows<{ user_id: string; kind: string; period_start: string }>((from, to) => supabase
        .from('summary_email_log').select('user_id, kind, period_start')
        .gte('period_start', since).neq('status', 'failed').order('id').range(from, to))
      return new Set(rows.map((r) => `${r.user_id}|${r.kind}|${r.period_start}`))
    },
    stats: (id, p) => rpc('email_summary_stats', { p_user_id: id, p_from: p.from, p_to: p.to }),
    money: (id, p) => rpc('email_summary_money', { p_user_id: id, p_from: p.from, p_to: p.to }),
    budgets: async (id) => {
      const { data, error } = await supabase
        .from('budget_limits').select('category_id, monthly_limit, rollover, created_at, category:categories(name)').eq('user_id', id)
      if (error) throw error
      return (data ?? []).map((b): Budget => ({
        ...b, name: (b.category as unknown as { name: string } | null)?.name ?? 'Uncategorized',
      }))
    },
    bills: async (id) => {
      const { data, error } = await supabase
        .from('recurring_rules').select('cadence, start_date, end_date, amount')
        .eq('user_id', id).eq('type', 'Expense').eq('is_active', true)
      if (error) throw error
      return (data ?? []) as Bill[]
    },
    claim: (id, kind, start, limit) =>
      rpc('claim_summary_email', { p_user_id: id, p_kind: kind, p_period_start: start, p_daily_limit: limit }),
    finish: async (id, kind, start, status) => {
      const { error } = await supabase.from('summary_email_log').update({ status })
        .eq('user_id', id).eq('kind', kind).eq('period_start', start)
      if (error) throw error
    },
    send: async (user, summary, key) => {
      await sendEmail(user.email, summary.subject, renderHtml(summary, APP_URL), { text: renderText(summary, APP_URL), key })
      // Resend takes only a few emails per second
      await new Promise((resolve) => setTimeout(resolve, 500))
    },
  }
}

const sendSummaries = (supabase: SupabaseClient) => runSummaries(summaryDeps(supabase))

async function testSummary(params: URLSearchParams): Promise<Response> {
  const user = params.get('user') ?? ''
  const kind = params.get('kind') ?? ''
  const date = params.get('date') ?? todayISO()
  if (!/^[0-9a-f-]{36}$/i.test(user) || !['weekly', 'monthly', 'yearly'].includes(kind)
    || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
    return Response.json({ error: 'test needs user (a profile id) and kind (weekly, monthly or yearly)' }, { status: 400 })
  }
  const work = sendTestSummary(summaryDeps(createClient(SUPABASE_URL, SERVICE_ROLE_KEY), date), user, kind as SummaryKind)
    .catch((err) => {
      console.error('test summary failed:', err)
      return { sent: false, reason: 'failed, see the function logs' }
    })
  // One email is quick enough to wait for; this finishes it if the caller hangs up
  EdgeRuntime.waitUntil(work)
  const result = await work
  console.log('test', JSON.stringify(result))
  return Response.json({ type: 'test', kind, ...result })
}

Deno.serve(async (req) => {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY || !RESEND_API_KEY || !CRON_SECRET) {
    return Response.json({ error: 'Server misconfigured: missing required environment variables' }, { status: 500 })
  }

  const authHeader = req.headers.get('authorization')
  if (!(await verifyBearerToken(authHeader, CRON_SECRET))) {
    return new Response('Unauthorized', { status: 401 })
  }

  const params = new URL(req.url).searchParams
  const type = params.get('type') ?? ''
  if (type === 'test') return testSummary(params)
  // 'weekly' and 'monthly' are the job names from before 039. Safe to mix: the
  // log keeps anyone from getting the same summary twice.
  const job = type === 'budget' ? runBudgetAlerts
    : ['summaries', 'weekly', 'monthly'].includes(type) ? sendSummaries
    : null
  if (!job) return Response.json({ error: 'type must be budget, summaries or test' }, { status: 400 })

  // pg_net hangs up after 5 seconds, so answer at once and finish in the
  // background. The result is in the function's logs.
  EdgeRuntime.waitUntil(
    job(createClient(SUPABASE_URL, SERVICE_ROLE_KEY))
      .then((result) => console.log(type, JSON.stringify(result)))
      .catch((err) => console.error(`${type} job failed:`, err)),
  )
  return Response.json({ type, started: true }, { status: 202 })
})
