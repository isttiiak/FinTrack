// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Sidebar from './Sidebar'
import { useDemoStore } from '@/stores/demoStore'
import { useUIStore } from '@/stores/uiStore'

const mockNavigate = vi.fn()

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, className, onClick }: { to: string; children: React.ReactNode; className?: string; onClick?: () => void }) => (
    <a href={to} className={className} onClick={(e) => { e.preventDefault(); onClick?.() }}>
      {children}
    </a>
  ),
  useNavigate: () => mockNavigate,
  useRouterState: ({ select }: { select: (s: { location: { pathname: string } }) => string }) =>
    select({ location: { pathname: '/dashboard' } }),
}))

vi.mock('@/components/common/NotificationBell', () => ({
  default: () => null,
}))

vi.mock('@/components/common/CalculatorToggleButton', () => ({
  default: () => null,
}))

describe('Sidebar', () => {
  beforeEach(() => {
    mockNavigate.mockReset()
    useDemoStore.getState().enterDemo()
    useUIStore.setState({ sidebarOpen: true })
  })

  afterEach(() => {
    useDemoStore.getState().exitDemo()
    useUIStore.setState({ sidebarOpen: false })
  })

  it('closes sidebar, exits demo mode, and navigates to landing on Exit demo click', async () => {
    const user = userEvent.setup()
    render(<Sidebar />)

    const exitBtn = screen.getByRole('button', { name: 'Exit demo' })
    await user.click(exitBtn)

    expect(useDemoStore.getState().isDemo).toBe(false)
    expect(useUIStore.getState().sidebarOpen).toBe(false)
    expect(mockNavigate).toHaveBeenCalledWith({ to: '/', replace: true })
  })
})
