// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'
import TrendArrow from './TrendArrow'

describe('TrendArrow', () => {
  it('renders inline-block so it stays on the same line as KPI values under Tailwind preflight', () => {
    const { container } = render(<TrendArrow positive size={15} />)
    const svg = container.querySelector('svg')
    expect(svg).not.toBeNull()
    expect(svg?.style.display).toBe('inline-block')
    expect(svg?.getAttribute('aria-hidden')).toBe('true')
  })
})
