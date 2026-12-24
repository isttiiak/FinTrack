interface IosNavigator extends Navigator {
  standalone?: boolean
}

/**
 * True for an app opened from the iPhone/iPad Home Screen on iOS 26 or later.
 *
 * There iOS paints its own progressive blur ("scroll edge effect") over the top of the web view, reaching about 34px
 * below the status bar. It sits above the page, so no z-index or CSS filter of ours can sharpen what is under it.
 * iOS freezes the OS number in the user agent, so anchor positioning (new in Safari 26) stands in for the version.
 */
export function hasIosTopBlur(win: Window & { CSS?: typeof CSS } = window): boolean {
  const nav = win.navigator as IosNavigator
  return (
    nav.standalone === true &&
    nav.maxTouchPoints > 0 &&
    win.CSS?.supports?.('anchor-name', '--a') === true
  )
}

/**
 * Marks <html> so globals.css can show the solid strip and keep content below the blur.
 * Deliberately measures nothing: window sizes are unreliable while a Home Screen app launches, which is how an
 * earlier version of this check missed the iPhone SE. CSS env() supplies the status bar height and stays live.
 */
export function initIosPwaLayout(win: Window = window): void {
  if (hasIosTopBlur(win)) win.document.documentElement.dataset.iosTopBlur = 'true'
}
