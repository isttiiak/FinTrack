import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

interface ModalPortalProps {
  children: ReactNode
}

// Renders modal overlays directly under document.body so ancestor CSS
// transforms (e.g. page-level Framer Motion wrappers) cannot shift or clip
// `position: fixed` overlays.
export default function ModalPortal({ children }: ModalPortalProps) {
  if (typeof document === 'undefined') {
    return <>{children}</>
  }
  return createPortal(children, document.body)
}
