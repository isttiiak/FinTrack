// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, fireEvent, screen } from '@testing-library/react'
import MonthPicker from './MonthPicker'

describe('MonthPicker', () => {
  it('forwards valid YYYY-MM values to onChange', () => {
    const onChange = vi.fn()
    render(<MonthPicker value="2026-12" onChange={onChange} />)

    fireEvent.change(screen.getByLabelText('Month'), { target: { value: '2026-11' } })
    expect(onChange).toHaveBeenCalledWith('2026-11')
  })

  it('ignores empty or malformed month values', () => {
    const onChange = vi.fn()
    render(<MonthPicker value="2026-12" onChange={onChange} />)

    const input = screen.getByLabelText('Month')
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.change(input, { target: { value: '2026-13' } })
    fireEvent.change(input, { target: { value: '2026-00' } })
    fireEvent.change(input, { target: { value: '2026-' } })
    expect(onChange).not.toHaveBeenCalled()
  })
})
