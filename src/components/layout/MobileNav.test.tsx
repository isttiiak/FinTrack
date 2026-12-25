// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import MobileNav from './MobileNav'

const { route } = vi.hoisted(() => ({ route: { pathname: '/' } }))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, className }: { to: string; children: React.ReactNode; className?: string }) => (
    <a href={to} className={className}>{children}</a>
  ),
  useRouterState: ({ select }: { select: (s: { location: { pathname: string } }) => string }) =>
    select({ location: route }),
}))

const highlighted = () =>
  [...document.querySelectorAll('.mobile-nav-item-active')].map((el) => el.textContent)

describe('MobileNav', () => {
  it.each([
    ['/dashboard', 'Home'],
    ['/ledger/123', 'Ledger'],
    ['/household/123', 'More'],
    ['/settings', 'More'],
  ])('on %s only %s is highlighted', (pathname, label) => {
    route.pathname = pathname
    render(<MobileNav />)
    expect(highlighted()).toEqual([label])
    expect(screen.getByRole('button', { name: 'More' })).toBeInTheDocument()
  })
})
