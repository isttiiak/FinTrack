// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { initAppUpdates, UPDATE_CHECK_INTERVAL_MS, UPDATE_MESSAGE } from './appUpdate'
import { useUIStore } from '@/stores/uiStore'

function fakeContainer(controlled: boolean) {
  const update = vi.fn().mockResolvedValue(undefined)
  const container = Object.assign(new EventTarget(), {
    controller: controlled ? {} : null,
    getRegistration: vi.fn().mockResolvedValue({ update }),
  })
  return { container: container as unknown as ServiceWorkerContainer, update }
}

const takeOver = (container: ServiceWorkerContainer) => container.dispatchEvent(new Event('controllerchange'))
const messages = () => useUIStore.getState().toasts.filter((t) => t.message === UPDATE_MESSAGE)

let visibility: DocumentVisibilityState
async function comeBack() {
  visibility = 'hidden'
  document.dispatchEvent(new Event('visibilitychange'))
  visibility = 'visible'
  document.dispatchEvent(new Event('visibilitychange'))
  await vi.advanceTimersByTimeAsync(0)
}

describe('initAppUpdates', () => {
  // Every call adds a listener to the shared document, so take them off again between tests.
  const added: [string, EventListenerOrEventListenerObject][] = []

  beforeEach(() => {
    vi.useFakeTimers()
    useUIStore.setState({ toasts: [] })
    visibility = 'visible'
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
    const original = document.addEventListener.bind(document)
    vi.spyOn(document, 'addEventListener').mockImplementation(
      (type: string, listener: EventListenerOrEventListenerObject) => {
        added.push([type, listener])
        original(type, listener)
      },
    )
  })

  afterEach(() => {
    for (const [type, listener] of added.splice(0)) document.removeEventListener(type, listener)
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('does nothing in a browser without service workers', () => {
    expect(() => initAppUpdates(undefined)).not.toThrow()
  })

  it('offers a reload when a new version takes over, and waits for the tap', () => {
    const { container } = fakeContainer(true)
    const reload = vi.fn()
    initAppUpdates(container, reload)
    takeOver(container)

    expect(messages()).toHaveLength(1)
    vi.advanceTimersByTime(24 * 60 * 60 * 1000)
    expect(messages()).toHaveLength(1)
    expect(reload).not.toHaveBeenCalled()

    messages()[0].action!.onClick()
    expect(reload).toHaveBeenCalledOnce()
  })

  it('stays quiet on the first ever visit, then reports the next version', () => {
    const { container } = fakeContainer(false)
    initAppUpdates(container, vi.fn())
    takeOver(container)
    expect(messages()).toHaveLength(0)
    takeOver(container)
    expect(messages()).toHaveLength(1)
  })

  it('shows one message for several releases, and a new one after it was dismissed', () => {
    const { container } = fakeContainer(true)
    initAppUpdates(container, vi.fn())
    takeOver(container)
    takeOver(container)
    expect(messages()).toHaveLength(1)

    useUIStore.getState().removeToast(messages()[0].id)
    takeOver(container)
    expect(messages()).toHaveLength(1)
  })

  it('checks for a new version when the app comes back, at most once an hour', async () => {
    const { container, update } = fakeContainer(true)
    initAppUpdates(container, vi.fn())
    await comeBack()
    expect(update).not.toHaveBeenCalled()

    vi.advanceTimersByTime(UPDATE_CHECK_INTERVAL_MS)
    await comeBack()
    await comeBack()
    expect(update).toHaveBeenCalledOnce()
  })

  it('survives a failed check and tries again later', async () => {
    const { container, update } = fakeContainer(true)
    update.mockRejectedValueOnce(new TypeError('offline'))
    initAppUpdates(container, vi.fn())
    for (let i = 0; i < 2; i++) {
      vi.advanceTimersByTime(UPDATE_CHECK_INTERVAL_MS)
      await comeBack()
    }
    expect(update).toHaveBeenCalledTimes(2)
  })
})
