// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import InlineAIInsightCard from './InlineAIInsightCard'

vi.mock('@/lib/groq', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/groq')>()),
  isAIReady: () => true,
}))

describe('InlineAIInsightCard', () => {
  it('hides the answer and shows it again without asking the AI twice', async () => {
    const user = userEvent.setup()
    const onRun = vi.fn().mockResolvedValue('Hotel was the biggest cost.')
    render(<InlineAIInsightCard title="AI event brief" subtitle="" resetKey="a" onRun={onRun} />)

    await user.click(screen.getByRole('button', { name: 'Analyze' }))
    expect(await screen.findByText(/Hotel was the biggest cost/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Hide insight' }))
    const show = screen.getByRole('button', { name: 'Show insight' })
    expect(show).toHaveAttribute('aria-expanded', 'false')

    await user.click(show)
    expect(await screen.findByText(/Hotel was the biggest cost/)).toBeInTheDocument()
    expect(onRun).toHaveBeenCalledTimes(1)
  })
})
