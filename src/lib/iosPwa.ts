interface IosNavigator extends Navigator {
  standalone?: boolean
}

/**
 * Returns true when running as an iOS Home Screen standalone PWA in portrait
 * orientation with the viewport drawn edge-to-edge under the status bar.
 *
 * On iOS 26 (e.g. iPhone SE 2020 with a cached `black-translucent` install),
 * UIKit renders a ~55px progressive blur band above the top of the WKWebView.
 * Checking `screenHeight - viewportHeight < 10` ensures we only reserve extra
 * clearance when the webview actually extends behind the status bar, so if iOS
 * honors `apple-mobile-web-app-status-bar-style="black"` (starting the webview
 * below the status bar) there is no double gap.
 */
export function isIosStandaloneEdgeToEdge(win: Window = window): boolean {
  const nav = win.navigator as IosNavigator
  if (nav.standalone !== true) return false
  if (win.innerWidth > win.innerHeight) return false

  const portraitScreenHeight = Math.max(win.screen.width, win.screen.height)
  const viewportHeight = Math.max(
    win.innerHeight,
    win.document.documentElement.clientHeight,
  )
  return portraitScreenHeight > 0 && portraitScreenHeight - viewportHeight < 10
}

/**
 * Synchronizes `document.documentElement.dataset.iosPwaCover` with the current
 * standalone edge-to-edge state and keeps it updated on orientation changes.
 * Deliberately ignores `resize` events so opening the software keyboard does
 * not toggle the top inset.
 */
export function initIosPwaLayout(win: Window = window): () => void {
  const sync = () => {
    if (isIosStandaloneEdgeToEdge(win)) {
      win.document.documentElement.dataset.iosPwaCover = 'true'
    } else {
      delete win.document.documentElement.dataset.iosPwaCover
    }
  }

  let rafId: number | null = null
  const handleOrientationChange = () => {
    sync()
    if (rafId !== null) win.cancelAnimationFrame(rafId)
    rafId = win.requestAnimationFrame(() => {
      rafId = null
      sync()
    })
  }

  sync()
  win.addEventListener('orientationchange', handleOrientationChange)

  return () => {
    win.removeEventListener('orientationchange', handleOrientationChange)
    if (rafId !== null) {
      win.cancelAnimationFrame(rafId)
      rafId = null
    }
  }
}
