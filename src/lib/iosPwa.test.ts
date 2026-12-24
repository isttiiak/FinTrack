import { describe, expect, it, vi } from 'vitest'
import { initIosPwaLayout, isIosStandaloneEdgeToEdge } from './iosPwa'

interface MockWindowOptions {
  standalone?: boolean
  screenWidth: number
  screenHeight: number
  innerWidth: number
  innerHeight: number
  clientHeight?: number
}

function createMockWindow({
  standalone,
  screenWidth,
  screenHeight,
  innerWidth,
  innerHeight,
  clientHeight = innerHeight,
}: MockWindowOptions) {
  const dataset: Record<string, string> = {}
  const listeners = new Map<string, Set<EventListener>>()
  const rafQueue: FrameRequestCallback[] = []

  const win = {
    navigator: standalone === undefined ? {} : { standalone },
    screen: { width: screenWidth, height: screenHeight },
    innerWidth,
    innerHeight,
    document: {
      documentElement: {
        dataset,
        clientHeight,
      },
    },
    addEventListener: vi.fn((event: string, listener: EventListener) => {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event)!.add(listener)
    }),
    removeEventListener: vi.fn((event: string, listener: EventListener) => {
      listeners.get(event)?.delete(listener)
    }),
    requestAnimationFrame: vi.fn((cb: FrameRequestCallback) => {
      rafQueue.push(cb)
      return rafQueue.length
    }),
    cancelAnimationFrame: vi.fn(),
  }

  return {
    win: win as unknown as Window,
    raw: win,
    dataset,
    dispatch(event: string) {
      listeners.get(event)?.forEach((fn) => fn(new Event(event)))
    },
    flushRaf() {
      const callbacks = rafQueue.splice(0, rafQueue.length)
      callbacks.forEach((cb) => cb(0))
    },
  }
}

describe('iosPwa', () => {
  it('returns false and does not set dataset in regular browser', () => {
    const { win, dataset } = createMockWindow({
      standalone: undefined,
      screenWidth: 375,
      screenHeight: 667,
      innerWidth: 375,
      innerHeight: 667,
    })

    expect(isIosStandaloneEdgeToEdge(win)).toBe(false)
    const cleanup = initIosPwaLayout(win)
    expect(dataset.iosPwaCover).toBeUndefined()
    cleanup()
  })

  it('returns true and sets dataset on iPhone SE 2020 edge-to-edge portrait PWA', () => {
    const { win, dataset } = createMockWindow({
      standalone: true,
      screenWidth: 375,
      screenHeight: 667,
      innerWidth: 375,
      innerHeight: 667,
    })

    expect(isIosStandaloneEdgeToEdge(win)).toBe(true)
    const cleanup = initIosPwaLayout(win)
    expect(dataset.iosPwaCover).toBe('true')
    cleanup()
  })

  it('returns false and removes dataset when webview starts below status bar', () => {
    const { win, dataset } = createMockWindow({
      standalone: true,
      screenWidth: 375,
      screenHeight: 667,
      innerWidth: 375,
      innerHeight: 647,
    })
    dataset.iosPwaCover = 'true'

    expect(isIosStandaloneEdgeToEdge(win)).toBe(false)
    const cleanup = initIosPwaLayout(win)
    expect(dataset.iosPwaCover).toBeUndefined()
    cleanup()
  })

  it('returns false in landscape PWA and removes dataset', () => {
    const { win, dataset } = createMockWindow({
      standalone: true,
      screenWidth: 375,
      screenHeight: 667,
      innerWidth: 667,
      innerHeight: 375,
    })
    dataset.iosPwaCover = 'true'

    expect(isIosStandaloneEdgeToEdge(win)).toBe(false)
    const cleanup = initIosPwaLayout(win)
    expect(dataset.iosPwaCover).toBeUndefined()
    cleanup()
  })

  it('updates dataset on orientationchange and removes listener on cleanup', () => {
    const mock = createMockWindow({
      standalone: true,
      screenWidth: 375,
      screenHeight: 667,
      innerWidth: 375,
      innerHeight: 667,
    })

    const cleanup = initIosPwaLayout(mock.win)
    expect(mock.dataset.iosPwaCover).toBe('true')

    mock.raw.innerWidth = 667
    mock.raw.innerHeight = 375
    mock.raw.document.documentElement.clientHeight = 375
    mock.dispatch('orientationchange')
    expect(mock.dataset.iosPwaCover).toBeUndefined()

    mock.raw.innerWidth = 375
    mock.raw.innerHeight = 667
    mock.raw.document.documentElement.clientHeight = 667
    mock.dispatch('orientationchange')
    mock.flushRaf()
    expect(mock.dataset.iosPwaCover).toBe('true')

    cleanup()
    expect(mock.raw.removeEventListener).toHaveBeenCalledWith(
      'orientationchange',
      expect.any(Function),
    )

    // After cleanup, orientationchange no longer mutates dataset
    mock.raw.innerWidth = 667
    mock.raw.innerHeight = 375
    mock.raw.document.documentElement.clientHeight = 375
    mock.dispatch('orientationchange')
    expect(mock.dataset.iosPwaCover).toBe('true')
  })
})
