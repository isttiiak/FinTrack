import { describe, expect, it } from 'vitest'
import { goalPace, summarizeGoals } from './goals'
import type { SavingsGoal, SavingsGoalEntry } from '@/types/goal.types'

const TODAY = '2026-12-25'
const goal = (id: string, over: Partial<SavingsGoal> = {}): SavingsGoal => ({
  id, user_id: 'u', name: id, target_amount: 1000, deadline: null, completed_at: null, created_at: '2026-12-01T00:00:00Z', ...over,
})
let n = 0
const entry = (goal_id: string, amount: number, entry_date = '2026-12-10'): SavingsGoalEntry => ({
  id: `e${++n}`, user_id: 'u', goal_id, amount, entry_date, created_at: `${entry_date}T00:00:00Z`,
})

describe('goalPace', () => {
  it('spreads what is left over the whole months left, rounded up', () => {
    expect(goalPace(30000, '2027-06-25', TODAY)).toEqual({ kind: 'monthly', amount: 5000 })
    // 24 June is one day short of six months
    expect(goalPace(30000, '2027-06-24', TODAY)).toEqual({ kind: 'monthly', amount: 6000 })
    expect(goalPace(1000, '2027-03-25', TODAY)).toEqual({ kind: 'monthly', amount: 334 })
    expect(goalPace(100, '2027-03-25', TODAY)).toEqual({ kind: 'monthly', amount: 33.34 })
    expect(goalPace(60.3, '2027-03-25', TODAY)).toEqual({ kind: 'monthly', amount: 20.1 })
  })

  it('says when there is under a month left, or none', () => {
    expect(goalPace(500, '2027-01-24', TODAY)).toEqual({ kind: 'soon' })
    expect(goalPace(500, TODAY, TODAY)).toEqual({ kind: 'soon' })
    expect(goalPace(500, '2026-12-24', TODAY)).toEqual({ kind: 'late' })
  })

  it('has nothing to say without a deadline or once it is reached', () => {
    expect(goalPace(500, null, TODAY)).toBeNull()
    expect(goalPace(0, '2026-01-01', TODAY)).toBeNull()
  })
})

describe('summarizeGoals', () => {
  it('adds up what went in and out, newest first', () => {
    const { active, setAside } = summarizeGoals([goal('a')], [entry('a', 300.1), entry('a', 200.2, '2026-12-20'), entry('a', -100, '2026-12-15')], TODAY)
    expect(active[0]).toMatchObject({ saved: 400.3, left: 599.7, percent: 40, reached: false })
    expect(active[0].entries.map((e) => e.amount)).toEqual([200.2, -100, 300.1])
    expect(setAside).toBe(400.3)
  })

  it('shows 100% only when the target is really reached, also when saving more', () => {
    const at = (amount: number) => summarizeGoals([goal('a')], [entry('a', amount)], TODAY).active[0]
    expect(at(999.99)).toMatchObject({ percent: 99, reached: false })
    expect(at(1000)).toMatchObject({ percent: 100, reached: true })
    expect(at(1500)).toMatchObject({ percent: 100, reached: true, left: 0, saved: 1500 })
  })

  it('a finished goal no longer sets money aside', () => {
    const r = summarizeGoals([goal('a', { completed_at: '2026-12-20T00:00:00Z' }), goal('b')], [entry('a', 900), entry('b', 50)], TODAY)
    expect(r.setAside).toBe(50)
    expect(r.done.map((g) => g.goal.id)).toEqual(['a'])
  })

  it('puts the nearest deadline first', () => {
    const r = summarizeGoals([goal('none'), goal('later', { deadline: '2027-09-01' }), goal('sooner', { deadline: '2027-02-01' })], [], TODAY)
    expect(r.active.map((g) => g.goal.id)).toEqual(['sooner', 'later', 'none'])
  })
})
