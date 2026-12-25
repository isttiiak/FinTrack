// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import {
  buildPaymentOptions, getBankMethod, getLastPaymentSource, saveLastPaymentSource, setBankMethod, sourceKey, toPaymentOption,
} from './paymentSource'
import { setActiveCurrency } from './utils'

beforeEach(() => {
  localStorage.clear()
  setActiveCurrency('BDT')
})

describe('sourceKey', () => {
  it('treats Card and Bank Transfer on one bank as the same source', () => {
    expect(sourceKey({ method: 'Card', account: 'Prime Bank' })).toBe(sourceKey({ method: 'Bank Transfer', account: 'prime bank ' }))
  })

  it('keeps a wallet and a bank with the same name apart', () => {
    expect(sourceKey({ method: 'MFS - Wise' })).not.toBe(sourceKey({ method: 'Card', account: 'Wise' }))
  })

  it('is null only when nothing is set', () => {
    expect(sourceKey({ method: '', account: '' })).toBeNull()
    expect(sourceKey({ method: 'Cheque' })).not.toBeNull()
  })
})

describe('buildPaymentOptions', () => {
  it('lists cash, wallets, then banks, with the fields each one saves', () => {
    expect(buildPaymentOptions(['MFS - bKash'], ['Prime Bank']).map(({ label, method, account }) => [label, method, account])).toEqual([
      ['Cash', 'Cash', 'Cash'],
      ['bKash', 'MFS - bKash', 'bKash'],
      ['Prime Bank', 'Bank Transfer', 'Prime Bank'],
    ])
  })

  it('keeps an entry source that is no longer in the lists, once', () => {
    const gone = { method: 'MFS - Upay', account: 'Upay' }
    expect(buildPaymentOptions([], [], [gone, gone, {}]).map((o) => o.label)).toEqual(['Cash', 'Upay'])
  })

  it('labels a bank payment with no bank, and imported free text', () => {
    expect(toPaymentOption({ method: 'Card' })?.label).toBe('Bank not set')
    expect(toPaymentOption({ method: 'Cheque', account: 'Prime Bank' })?.label).toBe('Cheque · Prime Bank')
  })
})

describe('remembered choices', () => {
  it('starts on Cash', () => {
    expect(getLastPaymentSource()).toEqual({ method: 'Cash', account: 'Cash' })
  })

  it('saves both fields together, so a blank account clears the old one', () => {
    saveLastPaymentSource('Cash', 'Cash')
    saveLastPaymentSource('Card', '')
    expect(getLastPaymentSource()).toEqual({ method: 'Card', account: '' })
  })

  it('drops a mismatched account left by older versions', () => {
    localStorage.setItem('pencekeep_last_method', 'Card')
    localStorage.setItem('pencekeep_last_account', 'bKash')
    expect(getLastPaymentSource()).toEqual({ method: 'Card', account: '' })
  })

  it('remembers Card or Transfer separately for money in and out', () => {
    expect([getBankMethod('out'), getBankMethod('in')]).toEqual(['Card', 'Bank Transfer'])
    setBankMethod('out', 'Bank Transfer')
    setBankMethod('in', 'Card')
    expect([getBankMethod('out'), getBankMethod('in')]).toEqual(['Bank Transfer', 'Card'])
    localStorage.setItem('pencekeep_bank_method', 'not json')
    expect(getBankMethod('out')).toBe('Card')
  })
})
