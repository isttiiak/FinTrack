import { useUIStore } from '@/stores/uiStore'

export const UPDATE_MESSAGE = 'A new version is ready.'

/** How long an app left open waits between update checks. */
export const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000

function showUpdateMessage(reload: () => void): void {
  const { toasts, addToast } = useUIStore.getState()
  if (toasts.some((t) => t.message === UPDATE_MESSAGE)) return
  // duration 0: it stays until the user reloads or dismisses it.
  addToast({ type: 'success', message: UPDATE_MESSAGE, action: { label: 'Reload', onClick: reload }, duration: 0 })
}

/**
 * Tells the user when a new release is ready, and never reloads by itself, so nothing being typed is lost.
 *
 * A new service worker takes over an open page as soon as it is installed (`registerType: 'autoUpdate'`), but the page
 * keeps running the old code until it reloads. The first ever visit also ends in a takeover, from no worker at all.
 * That page is already the newest version, so it gets no message.
 */
export function initAppUpdates(
  container: ServiceWorkerContainer | undefined = navigator.serviceWorker,
  reload: () => void = () => window.location.reload(),
): void {
  if (!container) return

  let controlled = container.controller !== null
  container.addEventListener('controllerchange', () => {
    if (controlled) showUpdateMessage(reload)
    controlled = true
  })

  // Browsers look for a new worker when a page loads. An installed app is often resumed for days without loading, so
  // look again when it comes back to the front.
  let lastCheck = Date.now()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - lastCheck < UPDATE_CHECK_INTERVAL_MS) return
    lastCheck = Date.now()
    container
      .getRegistration()
      .then((registration) => registration?.update())
      .catch(() => {
        // Offline or a failed check: the next one tries again.
      })
  })
}
