import { describe, expect, it } from 'vitest'
import {
  CSV_HEADERS, guessMapping, hasSignedAmounts, isTemplateFile, mappingProblem, normalizeCsvRows, parseSignedAmount, tableFromCells,
} from '@/lib/csvMapping'

describe('parseSignedAmount', () => {
  it.each([
    ['1,234.50', 1234.5], ['-৳50', -50], ['(75.00)', -75], ['75.00 DR', -75], ['75.00 CR', 75], ['$ -12.30', -12.3], ['0.00', 0], ['', null], ['n/a', null],
  ])('reads %s', (raw, expected) => expect(parseSignedAmount(raw)).toBe(expected))
})

describe('bank files', () => {
  const bank = tableFromCells([
    ['BRAC Bank PLC'],
    ['Account', '1234', '', '', ''],
    ['Transaction Date', 'Particulars', 'Withdrawal', 'Deposit', 'Balance'],
    ['13/12/2026', 'POS  SHWAPNO', '1,250.00', '', '9,000.00'],
    ['01/12/2026', 'SALARY', '', '50,000.00', '59,000.00'],
    ['', '', '', '', ''],
    ['', 'Closing balance', '', '', '59,000.00'],
  ])

  it('finds the header row and the separate in and out columns', () => {
    expect(bank.rows).toHaveLength(3)
    const mapping = guessMapping(bank.headers, bank.rows, 'MDY')
    expect(mapping).toEqual({
      columns: { date: 'Transaction Date', description: 'Particulars', moneyOut: 'Withdrawal', moneyIn: 'Deposit' },
      dateOrder: 'DMY', negativeIs: 'Expense',
    })
    const rows = normalizeCsvRows(bank.rows, mapping, (d) => (d === 'POS SHWAPNO' ? 'Food' : null))
    expect(rows[0]).toMatchObject({ Date: '2026-12-13', Type: 'Expense', Amount: '1250', Description: 'POS SHWAPNO', Category: 'Food' })
    expect(rows[1]).toMatchObject({ Date: '2026-12-01', Type: 'Income', Amount: '50000', Category: '' })
    expect(rows[2]).toMatchObject({ Date: '', Amount: '' })
  })

  it('reads one signed column either way round', () => {
    const { headers, rows } = tableFromCells([['Date', 'Description', 'Amount'], ['2026-12-01', 'Coffee', '-4.50'], ['2026-12-02', 'Refund', '10.00']])
    const mapping = guessMapping(headers, rows, 'DMY')
    expect(hasSignedAmounts(rows, mapping)).toBe(true)
    expect(normalizeCsvRows(rows, mapping).map((r) => [r.Type, r.Amount])).toEqual([['Expense', '4.5'], ['Income', '10']])
    expect(normalizeCsvRows(rows, { ...mapping, negativeIs: 'Income' }).map((r) => r.Type)).toEqual(['Income', 'Expense'])
  })

  it('treats an unsigned column as spending, unless the row says otherwise', () => {
    const { headers, rows } = tableFromCells([['Date', 'Details', 'Amount', 'Type'], ['2026-12-01', 'Shop', '20', 'Debit'], ['2026-12-02', 'Pay', '30', 'Credit'], ['2026-12-03', 'Cafe', '5', '']])
    expect(normalizeCsvRows(rows, guessMapping(headers, rows, 'DMY')).map((r) => r.Type)).toEqual(['Expense', 'Income', 'Expense'])
  })

  it('says what is missing', () => {
    expect(mappingProblem(guessMapping(['Foo', 'Bar'], [], 'DMY'))).toMatch(/date/)
    expect(mappingProblem(guessMapping(['Date', 'Bar'], [], 'DMY'))).toMatch(/amount/)
  })

  it('recognises the app template and keeps repeated headers apart', () => {
    expect(isTemplateFile([...CSV_HEADERS, 'Event'])).toBe(true)
    expect(isTemplateFile(bank.headers)).toBe(false)
    expect(tableFromCells([['Date', 'Amount', 'Amount'], ['a', 'b', 'c']]).headers).toEqual(['Date', 'Amount', 'Amount (2)'])
  })
})
