import { describe, expect, it } from 'vitest'
import { hasIosTopBlur, initIosPwaLayout } from './iosPwa'

function mockWindow({ standalone, touch = 5, safari26 = true }: { standalone?: boolean; touch?: number; safari26?: boolean }) {
  const dataset: Record<string, string> = {}
  const win = {
    navigator: { standalone, maxTouchPoints: touch },
    CSS: { supports: (prop: string) => prop === 'anchor-name' && safari26 },
    // Sizes reported mid-launch: must not matter
    innerWidth: 375,
    innerHeight: 0,
    document: { documentElement: { dataset } },
  }
  return { win: win as unknown as Window, dataset }
}

describe('iosPwa', () => {
  it('marks a Home Screen app on iOS 26, whatever size the window reports at launch', () => {
    const { win, dataset } = mockWindow({ standalone: true })
    expect(hasIosTopBlur(win)).toBe(true)
    initIosPwaLayout(win)
    expect(dataset.iosTopBlur).toBe('true')
  })

  it.each([
    ['a browser tab', { standalone: false }],
    ['Android and desktop, which have no navigator.standalone', {}],
    ['iOS before 26', { standalone: true, safari26: false }],
    ['a Mac web app', { standalone: true, touch: 0 }],
  ])('leaves %s alone', (_label, opts) => {
    const { win, dataset } = mockWindow(opts)
    initIosPwaLayout(win)
    expect(dataset.iosTopBlur).toBeUndefined()
  })
})
