import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  sanitizeParsedSharedExpense,
  parseNaturalLanguageSharedExpense,
  type ParseSharedExpenseContext,
} from '@/lib/aiParseSharedExpense'
import { groqChat } from '@/lib/groq'
import type { HouseholdMember } from '@/types/household.types'

vi.mock('@/lib/groq', () => ({
  groqChat: vi.fn(),
}))

const members: HouseholdMember[] = [
  {
    id: 'm-me',
    household_id: 'h1',
    user_id: 'u1',
    name: 'Istiak',
    role: 'owner',
    status: 'active',
    color_hex: '#4FA981',
    default_split_weight: 1,
    payout_info: null,
    left_at: null,
    created_at: '',
  },
  {
    id: 'm-rahim',
    household_id: 'h1',
    user_id: 'u2',
    name: 'Rahim',
    role: 'member',
    status: 'active',
    color_hex: '#C2A24E',
    default_split_weight: 1,
    payout_info: null,
    left_at: null,
    created_at: '',
  },
]

const baseCtx: ParseSharedExpenseContext = {
  members,
  meId: 'm-me',
  categories: ['Groceries', 'Rent', 'Utilities'],
  paymentMethods: ['Cash', 'bKash', 'Bank Transfer'],
  currency: 'BDT',
  today: '2026-12-20',
  canPickAnyPayer: true,
}

describe('sanitizeParsedSharedExpense', () => {
  it('normalizes valid fields including "me" payer and split member names', () => {
    const draft = sanitizeParsedSharedExpense(
      {
        description: 'Weekly groceries',
        amount: '1,250.50',
        expense_date: '2026-12-19',
        category: 'groceries',
        payment_method: 'bkash',
        paid_by: 'me',
        split_member_ids: ['m-me', 'Rahim', 'ghost-member'],
      },
      baseCtx,
    )

    expect(draft).toEqual({
      description: 'Weekly groceries',
      amount: 1250.5,
      expense_date: '2026-12-19',
      category: 'Groceries',
      payment_method: 'bKash',
      paid_by: 'm-me',
      split_member_ids: ['m-me', 'm-rahim'],
    })
  })

  it('ignores paid_by when canPickAnyPayer is false', () => {
    const draft = sanitizeParsedSharedExpense(
      {
        description: 'Electricity',
        amount: 900,
        paid_by: 'm-rahim',
        category: 'Utilities',
      },
      { ...baseCtx, canPickAnyPayer: false },
    )

    expect(draft?.paid_by).toBeUndefined()
    expect(draft?.description).toBe('Electricity')
    expect(draft?.amount).toBe(900)
    expect(draft?.category).toBe('Utilities')
  })

  it('defaults invalid dates to today and rejects unknown categories/methods', () => {
    const draft = sanitizeParsedSharedExpense(
      {
        description: 'Dinner',
        amount: 600,
        expense_date: '2026-02-30',
        category: 'Imaginary',
        payment_method: 'Crypto',
      },
      baseCtx,
    )

    expect(draft).toEqual({
      description: 'Dinner',
      amount: 600,
      expense_date: '2026-12-20',
    })
  })

  it('returns null when no useful fields are extracted', () => {
    expect(sanitizeParsedSharedExpense({ amount: -10, category: 'Invalid' }, baseCtx)).toBeNull()
  })
})

describe('parseNaturalLanguageSharedExpense', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('wraps user input in <user_input> tags and parses fenced JSON', async () => {
    vi.mocked(groqChat).mockResolvedValueOnce(
      '```json\n{"description":"Groceries","amount":1200,"expense_date":"2026-12-20","category":"Groceries","payment_method":"bKash","paid_by":"m-me","split_member_ids":["m-me","m-rahim"]}\n```',
    )

    const draft = await parseNaturalLanguageSharedExpense(
      'I paid 1200 for groceries via bKash split with Rahim',
      baseCtx,
    )

    expect(groqChat).toHaveBeenCalledTimes(1)
    expect(vi.mocked(groqChat).mock.calls[0][1]).toContain(
      '<user_input>I paid 1200 for groceries via bKash split with Rahim</user_input>',
    )
    expect(draft).toEqual({
      description: 'Groceries',
      amount: 1200,
      expense_date: '2026-12-20',
      category: 'Groceries',
      payment_method: 'bKash',
      paid_by: 'm-me',
      split_member_ids: ['m-me', 'm-rahim'],
    })
  })
})
