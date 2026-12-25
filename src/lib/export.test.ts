import { describe, it, expect } from 'vitest'
import {
  sanitizeSpreadsheetCell,
  buildTransactionExportRows,
  buildTransactionCsvText,
  buildEventExportRows,
  buildBudgetExportRows,
  buildBalanceExportRows,
  buildGoalEntryExportRows,
  buildGoalExportRows,
  buildRecurringExportRows,
  slugifyFilename,
  buildEventSummarySheetRows,
  buildEventCategorySheetRows,
} from '@/lib/export'
import { computeEventSummary } from '@/lib/events'
import type { Transaction, BudgetLimit, Category } from '@/types/expense.types'
import type { FinEvent } from '@/types/event.types'
import type { RecurringRule } from '@/types/recurring.types'

const makeCat = (over: Partial<Category> = {}): Category => ({
  id: 'c1',
  user_id: 'u1',
  name: 'Food',
  main_group: 'Food',
  type: 'Expense',
  color_hex: '#F97316',
  is_default: true,
  created_at: '',
  ...over,
})

const makeEvent = (over: Partial<FinEvent> = {}): FinEvent => ({
  id: 'ev1',
  user_id: 'u1',
  name: "Cox's Bazar Trip",
  description: 'Weekend trip',
  color_hex: '#0EA5E9',
  start_date: '2026-11-28',
  end_date: '2026-12-02',
  budget: 15000,
  status: 'active',
  created_at: '',
  ...over,
})

const makeTxn = (over: Partial<Transaction> = {}): Transaction => ({
  id: 't1',
  user_id: 'u1',
  category_id: 'c1',
  txn_date: '2026-11-29',
  type: 'Expense',
  amount: 2450,
  description: 'Seafood dinner',
  payment_method: 'Cash',
  account: 'Cash',
  event_id: null,
  created_at: '',
  category: makeCat(),
  event: null,
  ...over,
})

describe('sanitizeSpreadsheetCell', () => {
  it('prefixes cells starting with formula triggers (=, +, -, @, tab, CR)', () => {
    expect(sanitizeSpreadsheetCell('=HYPERLINK("http://evil","click")')).toBe('\'=HYPERLINK("http://evil","click")')
    expect(sanitizeSpreadsheetCell('+1+2')).toBe("'+1+2")
    expect(sanitizeSpreadsheetCell('-100')).toBe("'-100")
    expect(sanitizeSpreadsheetCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)")
    expect(sanitizeSpreadsheetCell('\tcmd')).toBe("'\tcmd")
    expect(sanitizeSpreadsheetCell('\rcmd')).toBe("'\rcmd")
  })

  it('leaves safe strings, embedded =, and empty strings unchanged', () => {
    expect(sanitizeSpreadsheetCell('Coffee at North End')).toBe('Coffee at North End')
    expect(sanitizeSpreadsheetCell('a=b')).toBe('a=b')
    expect(sanitizeSpreadsheetCell('')).toBe('')
  })
})

describe('buildTransactionExportRows', () => {
  it('includes the Event column and sanitizes formula-injection payloads', () => {
    const rows = buildTransactionExportRows([
      makeTxn({ event: makeEvent() }),
      makeTxn({
        id: 't2',
        description: '=CMD()',
        event: makeEvent({ name: '+Evil Event' }),
        category: null,
        payment_method: null,
        account: null,
      }),
    ])

    expect(rows[0]).toEqual({
      Date: '2026-11-29',
      Type: 'Expense',
      Category: 'Food',
      'Main Group': 'Food',
      Amount: 2450,
      Description: 'Seafood dinner',
      'Payment Method': 'Cash',
      Account: 'Cash',
      Event: "Cox's Bazar Trip",
    })
    expect(rows[1].Description).toBe("'=CMD()")
    expect(rows[1].Event).toBe("'+Evil Event")
    expect(rows[1].Amount).toBe(2450)
  })
})

describe('buildTransactionCsvText', () => {
  it('appends Event header and column with CSV quoting and formula escaping', () => {
    const csv = buildTransactionCsvText([
      makeTxn({ description: 'Dinner, "special"', event: makeEvent({ name: '=Trip' }) }),
    ])
    const [header, row] = csv.split('\n')
    expect(header).toBe('"Date","Type","Category","Main Group","Amount","Description","Payment Method","Account","Event"')
    expect(row).toBe('"2026-11-29","Expense","Food","Food","2450","Dinner, ""special""","Cash","Cash","\'=Trip"')
  })
})

describe('buildEventExportRows / buildBudgetExportRows / buildRecurringExportRows', () => {
  it('maps and sanitizes events, budgets, and recurring rules', () => {
    const eventRows = buildEventExportRows([makeEvent({ description: '@ping', end_date: null, budget: null })])
    expect(eventRows[0]).toEqual({
      Name: "Cox's Bazar Trip",
      Status: 'active',
      'Start Date': '2026-11-28',
      'End Date': '',
      Budget: '',
      Description: "'@ping",
    })

    const budget: BudgetLimit = {
      id: 'b1',
      user_id: 'u1',
      category_id: 'c1',
      monthly_limit: 5000,
      rollover: true,
      carryover: 750,
      effective_limit: 5750,
      created_at: '',
      category: makeCat({ name: '=Food' }),
    }
    expect(buildBudgetExportRows([budget])[0]).toEqual({
      Category: "'=Food",
      'Main Group': 'Food',
      'Monthly Limit': 5000,
      Rollover: 'Yes',
      Carryover: 750,
      'Effective Limit': 5750,
    })

    const rule: RecurringRule = {
      id: 'r1',
      user_id: 'u1',
      category_id: 'c1',
      type: 'Expense',
      amount: 599,
      description: '-Monthly bill',
      cadence: 'Monthly',
      start_date: '2026-01-01',
      end_date: null,
      payment_method: 'MFS - bKash',
      account: 'bKash',
      is_active: true,
      last_materialized_date: '2026-11-01',
      created_at: '',
      category: makeCat({ name: 'Phone Bill' }),
    }
    expect(buildRecurringExportRows([rule])[0]).toEqual({
      Type: 'Expense',
      Category: 'Phone Bill',
      Amount: 599,
      Cadence: 'Monthly',
      'Start Date': '2026-01-01',
      'End Date': '',
      'Last Materialized': '2026-11-01',
      Active: 'Yes',
      'Payment Method': 'MFS - bKash',
      Account: 'bKash',
      Description: "'-Monthly bill",
    })
  })
})

describe('buildBalanceExportRows', () => {
  it('names each kind of entry and sanitizes the note', () => {
    const base = { id: 'b', user_id: 'u', created_at: '', entry_date: '2026-12-25' }
    expect(buildBalanceExportRows([
      { ...base, kind: 'set', amount: 1000, note: null },
      { ...base, kind: 'add', amount: 50, note: '=SUM(1)', payment_method: 'Cash', account: 'Cash' },
    ], [
      { ...base, entry_date: '2026-12-24', kind: 'move', amount: 20, note: null, payment_method: 'MFS - Nagad', account: 'Nagad', to_payment_method: 'Card', to_account: '=Bank' },
    ])).toEqual([
      { Date: '2026-12-24', Type: 'Money moved', Amount: 20, Method: 'Nagad', 'To Method': "'=Bank", Note: '' },
      { Date: '2026-12-25', Type: 'Balance set', Amount: 1000, Method: '', 'To Method': '', Note: '' },
      { Date: '2026-12-25', Type: 'Money added', Amount: 50, Method: 'Cash', 'To Method': '', Note: "'=SUM(1)" },
    ])
  })
})

describe('savings goal export', () => {
  const goals = [
    { id: 'g1', user_id: 'u', name: '=Laptop', target_amount: 500, deadline: '2027-06-01', completed_at: null, created_at: '' },
    { id: 'g2', user_id: 'u', name: 'Trip', target_amount: 90, deadline: null, completed_at: '2026-12-20T00:00:00Z', created_at: '' },
  ]
  const base = { user_id: 'u', goal_id: 'g1', created_at: '' }
  const entries = [
    { ...base, id: 'e2', amount: -50, entry_date: '2026-12-22' },
    { ...base, id: 'e1', amount: 200, entry_date: '2026-12-21' },
  ]

  it('lists each goal with what it holds, and every entry by date', () => {
    expect(buildGoalExportRows(goals, entries)).toEqual([
      { Goal: "'=Laptop", Target: 500, Saved: 150, Deadline: '2027-06-01', Status: 'Active' },
      { Goal: 'Trip', Target: 90, Saved: 0, Deadline: '', Status: 'Finished' },
    ])
    expect(buildGoalEntryExportRows(goals, entries)).toEqual([
      { Date: '2026-12-21', Goal: "'=Laptop", Amount: 200 },
      { Date: '2026-12-22', Goal: "'=Laptop", Amount: -50 },
    ])
  })
})

describe('slugifyFilename', () => {
  it('normalizes event names and falls back when empty or punctuation-only', () => {
    expect(slugifyFilename("Cox's Bazar Trip")).toBe('cox-s-bazar-trip')
    expect(slugifyFilename('  ---  ')).toBe('event')
    expect(slugifyFilename('!!!', 'custom')).toBe('custom')
    expect(slugifyFilename('Wedding 2026!')).toBe('wedding-2026')
  })
})

describe('buildEventSummarySheetRows / buildEventCategorySheetRows', () => {
  it('builds single-event summary and category breakdown rows with formula sanitization', () => {
    const evilEvent = makeEvent({
      name: '=SUM(A1:A2)',
      description: '@evil',
      status: 'completed',
      budget: null,
    })
    const txns: Transaction[] = [
      makeTxn({ id: 't1', event_id: 'ev1', amount: 1500, category: makeCat({ name: '=Food' }) }),
      makeTxn({ id: 't2', event_id: 'ev1', type: 'Income', amount: 2000, category: null }),
    ]
    const summary = computeEventSummary(evilEvent, txns)

    expect(buildEventSummarySheetRows(evilEvent, summary)).toEqual([
      { Field: 'Event Name', Value: "'=SUM(A1:A2)" },
      { Field: 'Status', Value: 'Past' },
      { Field: 'Date Range', Value: '28 Nov – 02 Dec 2026' },
      { Field: 'Description', Value: "'@evil" },
      { Field: 'Budget', Value: '' },
      { Field: 'Total Spent', Value: 1500 },
      { Field: 'Contributions/Income', Value: 2000 },
      { Field: 'Net Cost', Value: -500 },
      { Field: 'Transaction Count', Value: 2 },
    ])

    expect(buildEventCategorySheetRows(summary)).toEqual([
      { Category: "'=Food", Amount: 1500, 'Share %': 100 },
    ])
  })

  it('returns an empty array when an event has no expense categories yet', () => {
    const emptySummary = computeEventSummary(makeEvent(), [])
    expect(buildEventCategorySheetRows(emptySummary)).toEqual([])
  })
})
