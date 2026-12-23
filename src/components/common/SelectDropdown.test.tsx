// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SelectDropdown from './SelectDropdown'

beforeAll(() => {
  if (!HTMLElement.prototype.hasPointerCapture) {
    HTMLElement.prototype.hasPointerCapture = () => false
  }
  if (!HTMLElement.prototype.setPointerCapture) {
    HTMLElement.prototype.setPointerCapture = () => {}
  }
  if (!HTMLElement.prototype.releasePointerCapture) {
    HTMLElement.prototype.releasePointerCapture = () => {}
  }
  if (!HTMLElement.prototype.scrollIntoView) {
    HTMLElement.prototype.scrollIntoView = () => {}
  }
})

describe('SelectDropdown', () => {
  it('renders a single chevron icon and supports empty-string option selection', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const options = [
      { value: '', label: 'All relationships' },
      { value: 'Friend', label: 'Friend' },
      { value: 'Colleague', label: 'Colleague' },
    ]

    const { rerender } = render(
      <SelectDropdown
        ariaLabel="Filter by relationship"
        value=""
        onChange={onChange}
        options={options}
      />,
    )

    const trigger = screen.getByRole('combobox', { name: 'Filter by relationship' })
    expect(trigger).toHaveTextContent('All relationships')
    expect(trigger.querySelectorAll('svg')).toHaveLength(1)

    await user.click(trigger)
    await user.click(await screen.findByRole('option', { name: 'Friend' }))
    expect(onChange).toHaveBeenCalledWith('Friend')

    rerender(
      <SelectDropdown
        ariaLabel="Filter by relationship"
        value="Friend"
        onChange={onChange}
        options={options}
      />,
    )

    await user.click(trigger)
    await user.click(await screen.findByRole('option', { name: 'All relationships' }))
    expect(onChange).toHaveBeenLastCalledWith('')
  })
})
