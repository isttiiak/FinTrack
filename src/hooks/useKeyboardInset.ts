import { useEffect } from 'react'

/** Smaller changes are the browser's own toolbars, not a keyboard. */
const MIN_KEYBOARD_PX = 120

/**
 * While mounted, exposes the on-screen keyboard to CSS. iOS and Android draw it over the page without resizing it,
 * so a full-height chat would keep its composer underneath. Sets on <html>:
 *   data-keyboard-open         present while the keyboard is up
 *   --keyboard-inset           its height
 *   --keyboard-viewport-top    how far iOS has pushed the page up to show the focused field
 */
export function useKeyboardInset() {
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const root = document.documentElement

    const clear = () => {
      delete root.dataset.keyboardOpen
      root.style.removeProperty('--keyboard-inset')
      root.style.removeProperty('--keyboard-viewport-top')
    }
    const sync = () => {
      const inset = Math.round(root.clientHeight - vv.height)
      // Pinch zoom also shrinks the visual viewport
      if (vv.scale > 1.05 || inset < MIN_KEYBOARD_PX) return clear()
      root.dataset.keyboardOpen = 'true'
      root.style.setProperty('--keyboard-inset', `${inset}px`)
      root.style.setProperty('--keyboard-viewport-top', `${Math.max(0, Math.round(vv.offsetTop))}px`)
    }

    sync()
    vv.addEventListener('resize', sync)
    vv.addEventListener('scroll', sync)
    return () => {
      vv.removeEventListener('resize', sync)
      vv.removeEventListener('scroll', sync)
      clear()
    }
  }, [])
}
