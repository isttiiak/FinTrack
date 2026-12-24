import { useEffect, useRef, useState } from 'react'
import { motion, useDragControls, useMotionValue } from 'framer-motion'
import { Check, Copy, GripHorizontal, X } from 'lucide-react'
import { useUIStore } from '@/stores/uiStore'
import { evaluate } from '@/lib/calculator'
import { cn, round2 } from '@/lib/utils'
import { scaleIn } from '@/lib/animations'
import './FloatingCalculatorPanel.css'

const KEYS: { label: string; kind: 'digit' | 'op' | 'clear' | 'equals'; value: string }[][] = [
  [
    { label: 'C', kind: 'clear', value: 'C' },
    { label: '(', kind: 'op', value: '(' },
    { label: ')', kind: 'op', value: ')' },
    { label: '⌫', kind: 'clear', value: 'back' },
  ],
  [
    { label: '7', kind: 'digit', value: '7' },
    { label: '8', kind: 'digit', value: '8' },
    { label: '9', kind: 'digit', value: '9' },
    { label: '÷', kind: 'op', value: '/' },
  ],
  [
    { label: '4', kind: 'digit', value: '4' },
    { label: '5', kind: 'digit', value: '5' },
    { label: '6', kind: 'digit', value: '6' },
    { label: '×', kind: 'op', value: '*' },
  ],
  [
    { label: '1', kind: 'digit', value: '1' },
    { label: '2', kind: 'digit', value: '2' },
    { label: '3', kind: 'digit', value: '3' },
    { label: '−', kind: 'op', value: '-' },
  ],
  [
    { label: '0', kind: 'digit', value: '0' },
    { label: '.', kind: 'digit', value: '.' },
    { label: '%', kind: 'op', value: '%' },
    { label: '+', kind: 'op', value: '+' },
  ],
]

export default function FloatingCalculatorPanel() {
  const calculatorPosition = useUIStore((s) => s.calculatorPosition)
  const setCalculatorPosition = useUIStore((s) => s.setCalculatorPosition)
  const setCalculatorOpen = useUIStore((s) => s.setCalculatorOpen)

  const [expression, setExpression] = useState('')
  const [committedValue, setCommittedValue] = useState(0)
  const [copied, setCopied] = useState(false)

  const panelRef = useRef<HTMLDivElement>(null)
  const constraintsRef = useRef<HTMLDivElement>(null)
  const dragControls = useDragControls()
  const x = useMotionValue(calculatorPosition.x)
  const y = useMotionValue(calculatorPosition.y)

  useEffect(() => {
    const panel = panelRef.current
    if (!panel) return

    const clampPosition = (useDefaultIfUnset: boolean) => {
      const width = panel.offsetWidth
      const height = panel.offsetHeight
      const maxX = Math.max(8, window.innerWidth - width - 8)
      const maxY = Math.max(8, window.innerHeight - height - 8)

      // Default first-open position: near wherever the trigger button
      // actually is. On desktop that's the sidebar's bottom-left (240px
      // sidebar + margin), so open just clear of it, low on screen. On
      // mobile the trigger is the topbar's calculator icon (top-right), so
      // open near the top-right instead of the old bottom-left default.
      const isDesktop = window.innerWidth >= 769
      const topbar = document.querySelector('.app-topbar')
      const topbarBottom = !isDesktop && topbar && getComputedStyle(topbar).display !== 'none'
        ? Math.ceil(topbar.getBoundingClientRect().bottom)
        : 0
      const minY = Math.max(8, topbarBottom + 8)
      const defaultX = isDesktop ? 264 : maxX
      const defaultY = isDesktop ? Math.max(8, maxY - 100) : minY
      const curX = x.get()
      const curY = y.get()
      const isUnset = useDefaultIfUnset && calculatorPosition.x === 0 && calculatorPosition.y === 0
      const targetX = isUnset ? defaultX : useDefaultIfUnset ? calculatorPosition.x : curX
      const targetY = isUnset ? defaultY : useDefaultIfUnset ? calculatorPosition.y : curY
      x.set(Math.min(Math.max(targetX, 8), maxX))
      y.set(Math.min(Math.max(targetY, minY), Math.max(minY, maxY)))
    }

    clampPosition(true)
    const handleResize = () => clampPosition(false)
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function handleDragEnd() {
    setCalculatorPosition({ x: x.get(), y: y.get() })
  }

  function updateExpression(next: string) {
    if (next.length > 64) return
    setExpression(next)
    const result = evaluate(next)
    if (result.ok) setCommittedValue(round2(result.value))
  }

  function pressKey(key: (typeof KEYS)[number][number]) {
    if (key.kind === 'clear' && key.value === 'C') {
      setExpression('')
      setCommittedValue(0)
      return
    }
    if (key.kind === 'clear' && key.value === 'back') {
      updateExpression(expression.slice(0, -1))
      return
    }
    updateExpression(expression + key.value)
  }

  function pressEquals() {
    const result = evaluate(expression)
    if (result.ok) {
      const rounded = round2(result.value)
      setExpression(String(rounded))
      setCommittedValue(rounded)
    }
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(String(committedValue))
      setCopied(true)
      setTimeout(() => setCopied(false), 1200)
    } catch {
      // clipboard permission denied — nothing more we can do here
    }
  }

  return (
    <div ref={constraintsRef} className="fcp-constraints">
      <motion.div
        ref={panelRef}
        className="fcp-panel"
        role="region"
        aria-label="Calculator"
        style={{ x, y }}
        drag
        dragControls={dragControls}
        dragListener={false}
        dragConstraints={constraintsRef}
        dragMomentum={false}
        dragElastic={0.05}
        onDragEnd={handleDragEnd}
        variants={scaleIn}
        initial="initial"
        animate="animate"
        exit="exit"
      >
        <div className="fcp-header" onPointerDown={(e) => dragControls.start(e)}>
          <GripHorizontal size={16} className="fcp-grip" />
          <span className="fcp-title">Calculator</span>
          <button aria-label="Close calculator"
            type="button"
            className="fcp-close"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setCalculatorOpen(false)}
          >
            <X size={16} />
          </button>
        </div>

        <div className="fcp-screen">
          <button type="button" className="fcp-copy" onClick={handleCopy} title="Copy result">
            {copied ? <Check size={14} /> : <Copy size={14} />}
          </button>
          <div className="fcp-expression">{expression || '0'}</div>
          <div className="fcp-result">{committedValue}</div>
        </div>

        <div className="fcp-grid">
          {KEYS.flat().map((key) => (
            <button
              key={key.label + key.kind}
              type="button"
              className={cn(
                'fcp-key',
                key.kind === 'op' && 'fcp-key-op',
                key.kind === 'clear' && 'fcp-key-clear',
              )}
              onClick={() => pressKey(key)}
            >
              {key.label}
            </button>
          ))}
          <button type="button" className="fcp-key fcp-key-equals" onClick={pressEquals}>
            =
          </button>
        </div>
      </motion.div>

    </div>
  )
}
