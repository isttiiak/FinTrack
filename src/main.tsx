import '@/lib/legacyStorage'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@fontsource-variable/plus-jakarta-sans'
import '@/styles/globals.css'
import { initAppUpdates } from '@/lib/appUpdate'
import { initIosPwaLayout } from '@/lib/iosPwa'
import App from './App'

initIosPwaLayout()
initAppUpdates()

const root = document.getElementById('root')
if (!root) throw new Error('Root element not found')

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
