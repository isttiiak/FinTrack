import { useEffect } from 'react'
import { Outlet, Link, useRouterState } from '@tanstack/react-router'
import { motion, AnimatePresence } from 'framer-motion'
import { Menu, Search, Sparkles } from 'lucide-react'
import Sidebar from './Sidebar'
import MobileNav from './MobileNav'
import ConfirmDialog from '@/components/common/ConfirmDialog'
import CommandPalette from '@/components/common/CommandPalette'
import CalculatorToggleButton from '@/components/common/CalculatorToggleButton'
import FloatingCalculatorPanel from '@/components/common/FloatingCalculatorPanel'
import NotificationBell from '@/components/common/NotificationBell'
import GlobalAdvisorDrawer from '@/components/ai/GlobalAdvisorDrawer'
import { Logo } from '@/components/common/Logo'
import { isAIEnabled } from '@/lib/groq'
import { useAISettingsVersion } from '@/lib/aiKeySync'
import { useNotificationsRealtime } from '@/hooks/useNotifications'
import { useAutoMaterializeRecurring } from '@/hooks/useRecurring'
import { useDemoStore } from '@/stores/demoStore'
import { useUIStore } from '@/stores/uiStore'
import './AppShell.css'

export default function AppShell() {
  const isDemo = useDemoStore((s) => s.isDemo)
  const exitDemo = useDemoStore((s) => s.exitDemo)
  const { toggleSidebar, calculatorOpen, advisorOpen, toggleAdvisor, setPaletteOpen } = useUIStore()
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  useAISettingsVersion() // re-render when AI settings arrive from the account
  useNotificationsRealtime()
  useAutoMaterializeRecurring()

  useEffect(() => {
    // A link to a section, such as /settings#emails, starts there instead. Pages
    // load lazily, so the section may not be on the page yet.
    const id = window.location.hash.slice(1)
    if (!id) {
      window.scrollTo(0, 0)
      return
    }
    let tries = 0
    const timer = setInterval(() => {
      const section = document.getElementById(id)
      section?.scrollIntoView()
      if (section || ++tries >= 30) clearInterval(timer)
    }, 100)
    return () => clearInterval(timer)
  }, [pathname])

  return (
    <div className="app-shell">
      <Sidebar />

      <div className="app-main">
        {/* Mobile topbar (fixed frosted-glass header below safe-area-inset-top) */}
        <header className="app-topbar">
          <button className="topbar-menu-btn" onClick={toggleSidebar} aria-label="Open sidebar">
            <Menu size={20} />
          </button>
          <div className="topbar-brand">
            <Logo size={24} />
            <span>Pencekeep</span>
          </div>
          <div className="topbar-actions">
            {isAIEnabled() && (
              <button
                className="topbar-calc-btn"
                onClick={toggleAdvisor}
                aria-label="Open AI Financial Advisor"
                title="AI Financial Advisor"
              >
                <Sparkles size={19} />
              </button>
            )}
            <button className="topbar-calc-btn" onClick={() => setPaletteOpen(true)} aria-label="Search" title="Search">
              <Search size={20} />
            </button>
            <NotificationBell variant="topbar" />
            <CalculatorToggleButton className="topbar-calc-btn" />
          </div>
        </header>

        {/* Demo banner */}
        <AnimatePresence>
          {isDemo && (
            <motion.div
              className="demo-banner"
              role="region"
              aria-label="Demo mode"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
            >
              <div className="demo-banner-inner">
                <span>Demo mode: data is not saved.</span>
                <Link to="/signup" className="demo-banner-cta" onClick={() => exitDemo()}>Sign up to keep your data →</Link>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Page content — each page handles its own entrance animation */}
        <main className="app-content">
          <Outlet />
        </main>
      </div>

      <MobileNav />
      <ConfirmDialog />
      <CommandPalette />
      <AnimatePresence>
        {calculatorOpen && <FloatingCalculatorPanel />}
      </AnimatePresence>
      <AnimatePresence>
        {advisorOpen && <GlobalAdvisorDrawer />}
      </AnimatePresence>

    </div>
  )
}
