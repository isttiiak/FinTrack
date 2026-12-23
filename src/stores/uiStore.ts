import { create } from 'zustand'
import { getCalculatorPosition, setCalculatorPosition as persistCalculatorPosition } from '@/lib/calculatorPrefs'

interface UIState {
  sidebarOpen: boolean
  quickAddOpen: boolean
  paletteOpen: boolean
  // Set by the command palette; ExpensesPage consumes it to jump to a month + search.
  expenseJump: { month: string; search: string } | null
  editingTransactionId: string | null
  editingLedgerId: string | null
  toasts: Toast[]
  calculatorOpen: boolean
  calculatorPosition: { x: number; y: number }
  advisorOpen: boolean
  setSidebarOpen: (open: boolean) => void
  toggleSidebar: () => void
  setQuickAddOpen: (open: boolean) => void
  setPaletteOpen: (open: boolean) => void
  setExpenseJump: (jump: { month: string; search: string } | null) => void
  setEditingTransaction: (id: string | null) => void
  setEditingLedger: (id: string | null) => void
  addToast: (toast: Omit<Toast, 'id'>) => void
  removeToast: (id: string) => void
  setCalculatorOpen: (open: boolean) => void
  setCalculatorPosition: (pos: { x: number; y: number }) => void
  setAdvisorOpen: (open: boolean) => void
  toggleAdvisor: () => void
}

export interface Toast {
  id: string
  type: 'success' | 'error' | 'warning' | 'info'
  message: string
  action?: { label: string; onClick: () => void }
  duration?: number
}

let toastCounter = 0
const toastTimers = new Map<string, ReturnType<typeof setTimeout>>()

export const useUIStore = create<UIState>((set) => ({
  // false: only gates the mobile drawer transform (see Sidebar.tsx's
  // @media max-width:768px block) — desktop's sidebar is unconditionally
  // visible regardless of this flag, so this has no effect there. Starting
  // true made the mobile drawer render open-over-content on every fresh
  // page load until the user tapped a nav link.
  sidebarOpen: false,
  quickAddOpen: false,
  paletteOpen: false,
  expenseJump: null,
  editingTransactionId: null,
  editingLedgerId: null,
  toasts: [],
  calculatorOpen: false,
  calculatorPosition: getCalculatorPosition() ?? { x: 0, y: 0 },
  advisorOpen: false,

  setSidebarOpen: (open) => set({ sidebarOpen: open }),
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  setQuickAddOpen: (open) => set({ quickAddOpen: open }),
  setPaletteOpen: (open) => set({ paletteOpen: open }),
  setExpenseJump: (jump) => set({ expenseJump: jump }),
  setEditingTransaction: (id) => set({ editingTransactionId: id }),
  setEditingLedger: (id) => set({ editingLedgerId: id }),
  setCalculatorOpen: (open) => set({ calculatorOpen: open }),
  setAdvisorOpen: (open) => set({ advisorOpen: open }),
  toggleAdvisor: () => set((s) => ({ advisorOpen: !s.advisorOpen })),
  setCalculatorPosition: (pos) => {
    persistCalculatorPosition(pos)
    set({ calculatorPosition: pos })
  },

  addToast: (toast) => {
    const id = String(++toastCounter)
    set((s) => ({ toasts: [...s.toasts, { ...toast, id }] }))
    const duration = toast.duration ?? 4000
    if (duration > 0) {
      const timer = setTimeout(() => {
        toastTimers.delete(id)
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
      }, duration)
      toastTimers.set(id, timer)
    }
  },

  removeToast: (id) => {
    const timer = toastTimers.get(id)
    if (timer) {
      clearTimeout(timer)
      toastTimers.delete(id)
    }
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
  },
}))
