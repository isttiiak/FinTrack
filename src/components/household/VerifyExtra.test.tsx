// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import VerifyExtra from './VerifyExtra'

const props = { payerName: 'Jawad', receiverName: 'You', fmt: (n: number) => `৳${n}`, keep: true, onChange: vi.fn() }

it('lets the receiver turn down an extra the payer offered', async () => {
  render(<VerifyExtra {...props} settlement={{ id: 's', extra_kept: 23.32 }} extra={23.32} />)
  const box = screen.getByRole('checkbox', { name: /Accept the extra ৳23.32/ })
  expect(box).toBeChecked()
  await userEvent.click(box)
  expect(props.onChange).toHaveBeenCalledWith(false)
})

it('only warns when the payer wants the extra back', () => {
  render(<VerifyExtra {...props} settlement={{ id: 's', extra_kept: 0 }} extra={23.32} />)
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  expect(screen.getByText(/You will owe it back to Jawad/)).toBeInTheDocument()
})

it('shows nothing for an exact payment', () => {
  const { container } = render(<VerifyExtra {...props} settlement={{ id: 's', extra_kept: 0 }} extra={0} />)
  expect(container).toBeEmptyDOMElement()
})
