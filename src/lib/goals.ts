import { round2 } from '@/lib/utils'
import type { SavingsGoal, SavingsGoalEntry } from '@/types/goal.types'

export type GoalPace =
  | { kind: 'monthly'; amount: number }
  | { kind: 'soon' }   // less than a month left
  | { kind: 'late' }

export interface GoalProgress {
  goal: SavingsGoal
  /** Newest first */
  entries: SavingsGoalEntry[]
  saved: number
  left: number
  /** 0 to 100 */
  percent: number
  reached: boolean
  /** null without a deadline, or once the target is reached */
  pace: GoalPace | null
}

export interface GoalsSummary {
  active: GoalProgress[]
  done: GoalProgress[]
  /** What the goals still being saved for hold together */
  setAside: number
}

function wholeMonths(from: string, to: string): number {
  const [y1, m1, d1] = from.split('-').map(Number)
  const [y2, m2, d2] = to.split('-').map(Number)
  return (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0)
}

/** What to save each month. Rounded up, so keeping to it always gets there in time. */
export function goalPace(left: number, deadline: string | null, today: string): GoalPace | null {
  if (!deadline || left <= 0) return null
  if (deadline < today) return { kind: 'late' }
  const months = wholeMonths(today, deadline)
  if (months < 1) return { kind: 'soon' }
  const monthly = left / months
  return { kind: 'monthly', amount: monthly >= 100 ? Math.ceil(monthly) : Math.ceil(round2(monthly * 100)) / 100 }
}

export function summarizeGoals(goals: SavingsGoal[], entries: SavingsGoalEntry[], today: string): GoalsSummary {
  const byGoal = new Map<string, SavingsGoalEntry[]>()
  for (const e of entries) byGoal.set(e.goal_id, [...(byGoal.get(e.goal_id) ?? []), e])

  const all = goals.map((goal): GoalProgress => {
    const own = (byGoal.get(goal.id) ?? [])
      .sort((a, b) => b.entry_date.localeCompare(a.entry_date) || b.created_at.localeCompare(a.created_at))
    const saved = Math.max(0, round2(own.reduce((s, e) => s + e.amount, 0)))
    const left = Math.max(0, round2(goal.target_amount - saved))
    return {
      goal, entries: own, saved, left,
      // Never shows 100% before it is really there
      percent: left === 0 ? 100 : Math.min(99, Math.floor((saved / goal.target_amount) * 100)),
      reached: left === 0,
      pace: goalPace(left, goal.deadline, today),
    }
  })
  const active = all
    .filter((g) => !g.goal.completed_at)
    .sort((a, b) =>
      (a.goal.deadline ?? '9999').localeCompare(b.goal.deadline ?? '9999') || a.goal.created_at.localeCompare(b.goal.created_at))
  const done = all
    .filter((g) => g.goal.completed_at)
    .sort((a, b) => b.goal.completed_at!.localeCompare(a.goal.completed_at!))
  return { active, done, setAside: round2(active.reduce((s, g) => s + g.saved, 0)) }
}
