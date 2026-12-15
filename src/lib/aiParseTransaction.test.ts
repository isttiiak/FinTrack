import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  extractJsonObject,
  sanitizeParsedTxn,
  parseNaturalLanguageTxn,
  type ParseTxnContext,
} from '@/lib/aiParseTransaction'
import { groqChat } from '@/lib/groq'
import { setActiveCurrency } from '@/lib/utils'
import type { Category } from '@/types/expense.types'
import type { FinEvent } from '@/types/event.types'

vi.mock('@/lib/groq', () => ({
  groqChat: vi.fn(),
}))

const makeCat = (id: string, name: string, type: 'Expense' | 'Income' = 'Expense'): Category => ({
  id,
  user_id: 'u1',
  name,
  main_group: name,
  type,
  color_hex: '#4FA981',
  is_default: true,
  created_at: '',
})

const makeEvent = (id: string, name: string, status: 'active' | 'completed' = 'active'): FinEvent => ({
  id,
  user_id: 'u1',
  name,
  description: null,
  color_hex: '#0EA5E9',
  start_date: '2026-12-01',
  end_date: null,
  budget: null,
  status,
  created_at: '',
})

const baseCtx: ParseTxnContext = {
  today: '2026-12-15',
  allowIncome: true,
  categories: [
    makeCat('cat-uber', 'Uber/Pathao', 'Expense'),
    makeCat('cat-food', 'Food', 'Expense'),
    makeCat('cat-sal', 'Salary', 'Income'),
  ],
  events: [
    makeEvent('ev-cox', "Cox's Bazar Trip", 'active'),
  ],
  paymentMethods: ['Cash', 'Card', 'Bank Transfer', 'MFS - bKash', 'MFS - Nagad'],
  bankAccounts: ['BRAC Bank Savings', 'Prime Bank'],
}

describe('extractJsonObject', () => {
  it('parses clean JSON, markdown fenced JSON, and prose-wrapped JSON', () => {
    expect(extractJsonObject('{"amount":450}')).toEqual({ amount: 450 })
    expect(extractJsonObject('```json\n{"amount": 450, "type": "Expense"}\n```')).toEqual({
      amount: 450,
      type: 'Expense',
    })
    expect(extractJsonObject('Here is the result:\n{"description":"Lunch"}\nDone.')).toEqual({
      description: 'Lunch',
    })
  })

  it('returns null for malformed JSON or non-object JSON values', () => {
    expect(extractJsonObject('not json at all')).toBeNull()
    expect(extractJsonObject('[1, 2, 3]')).toBeNull()
    expect(extractJsonObject('{"broken": ')).toBeNull()
    expect(extractJsonObject('   ')).toBeNull()
  })
})

describe('sanitizeParsedTxn', () => {
  beforeEach(() => {
    setActiveCurrency('BDT')
  })

  it('accepts a valid payload and normalizes MFS payment method + auto account', () => {
    const draft = sanitizeParsedTxn(
      {
        type: 'Expense',
        amount: 450,
        txn_date: '2026-12-14',
        description: 'Uber ride',
        category_id: 'cat-uber',
        payment_method: 'bKash',
        event_id: 'ev-cox',
      },
      baseCtx,
    )

    expect(draft).toEqual({
      type: 'Expense',
      amount: 450,
      txn_date: '2026-12-14',
      description: 'Uber ride',
      category_id: 'cat-uber',
      payment_method: 'MFS - bKash',
      account: 'bKash',
      event_id: 'ev-cox',
    })
  })

  it('discards hallucinated category_id and event_id while keeping valid fields', () => {
    const draft = sanitizeParsedTxn(
      {
        type: 'Expense',
        amount: 320,
        description: 'Coffee with friend',
        category_id: 'cat-hallucinated',
        event_id: 'ev-nonexistent',
        payment_method: 'Cash',
      },
      baseCtx,
    )

    expect(draft).toEqual({
      type: 'Expense',
      amount: 320,
      txn_date: '2026-12-15',
      description: 'Coffee with friend',
      payment_method: 'Cash',
      account: 'Cash',
    })
  })

  it('defaults txn_date to ctx.today when missing or invalid calendar date', () => {
    expect(sanitizeParsedTxn({ amount: 100 }, baseCtx)?.txn_date).toBe('2026-12-15')
    expect(sanitizeParsedTxn({ amount: 100, txn_date: 'yesterday' }, baseCtx)?.txn_date).toBe('2026-12-15')
    expect(sanitizeParsedTxn({ amount: 100, txn_date: '2026-02-30' }, baseCtx)?.txn_date).toBe('2026-12-15')
  })

  it('blocks Income type and Income categories when allowIncome is false', () => {
    const draft = sanitizeParsedTxn(
      {
        type: 'Income',
        amount: 50000,
        description: 'Monthly pay',
        category_id: 'cat-sal',
      },
      { ...baseCtx, allowIncome: false },
    )

    expect(draft).toEqual({
      type: 'Expense',
      amount: 50000,
      txn_date: '2026-12-15',
      description: 'Monthly pay',
    })
  })

  it('validates Card/Bank Transfer account against known bankAccounts', () => {
    const valid = sanitizeParsedTxn(
      { amount: 1200, payment_method: 'Card', account: 'brac bank savings' },
      baseCtx,
    )
    expect(valid?.payment_method).toBe('Card')
    expect(valid?.account).toBe('BRAC Bank Savings')

    const unknownAcc = sanitizeParsedTxn(
      { amount: 1200, payment_method: 'Card', account: 'Fake Bank' },
      baseCtx,
    )
    expect(unknownAcc?.payment_method).toBe('Card')
    expect(unknownAcc?.account).toBeUndefined()
  })

  it('returns null when no useful fields were extracted', () => {
    expect(sanitizeParsedTxn({ type: 'Expense', txn_date: '2026-12-15' }, baseCtx)).toBeNull()
  })
})

describe('parseNaturalLanguageTxn', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setActiveCurrency('BDT')
  })

  it('wraps user text in <user_input> tags and parses fenced JSON response', async () => {
    vi.mocked(groqChat).mockResolvedValueOnce(
      '```json\n{"type":"Expense","amount":450,"txn_date":"2026-12-15","description":"Uber","category_id":"cat-uber","payment_method":"MFS - bKash","account":"bKash","event_id":"ev-cox"}\n```',
    )

    const draft = await parseNaturalLanguageTxn("Spent 450 on Uber via bKash for Cox's Bazar trip", baseCtx)

    expect(groqChat).toHaveBeenCalledTimes(1)
    const [, userPrompt] = vi.mocked(groqChat).mock.calls[0]
    expect(userPrompt).toContain("<user_input>Spent 450 on Uber via bKash for Cox's Bazar trip</user_input>")
    expect(draft).toEqual({
      type: 'Expense',
      amount: 450,
      txn_date: '2026-12-15',
      description: 'Uber',
      category_id: 'cat-uber',
      payment_method: 'MFS - bKash',
      account: 'bKash',
      event_id: 'ev-cox',
    })
  })

  it('falls back safely to null when Groq returns malformed non-JSON text', async () => {
    vi.mocked(groqChat).mockResolvedValueOnce('Sorry, I could not understand that.')
    const draft = await parseNaturalLanguageTxn('gibberish', baseCtx)
    expect(draft).toBeNull()
  })
})
