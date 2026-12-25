import { useMemo, useRef, useState } from 'react'
import ModalPortal from '@/components/common/ModalPortal'
import { motion } from 'framer-motion'
import { Download, FileText, Printer, X } from 'lucide-react'
import { scaleIn } from '@/lib/animations'
import { formatMoney } from '@/lib/household'
import {
  buildHouseholdAnalytics,
  resolveHouseholdPeriod,
  type HouseholdPeriodPreset,
} from '@/lib/householdAnalytics'
import { exportHouseholdCsv } from '@/lib/householdExport'
import { useModalA11y } from '@/hooks/useModalA11y'
import { useUIStore } from '@/stores/uiStore'
import { cn, formatDate, toISODateString } from '@/lib/utils'
import type { HouseholdDetail, HouseholdMember } from '@/types/household.types'
import './HouseholdReport.css'

interface HouseholdReportModalProps {
  detail: HouseholdDetail
  onClose: () => void
}

const REPORT_PRESETS: Array<[HouseholdPeriodPreset, string]> = [
  ['all_time', 'All Time'],
  ['this_month', 'This Month'],
  ['last_month', 'Last Month'],
  ['custom', 'Custom Range'],
]

function resolveLogger(
  createdBy: string | null,
  payer: HouseholdMember | undefined,
  members: HouseholdMember[],
): string | null {
  if (!createdBy) return null
  const logger = members.find((m) => m.user_id === createdBy)
  if (!logger) return null
  if (payer && payer.user_id === createdBy) return null
  return logger.name
}

const PRINT_STYLES = `
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #ffffff; color: #111827; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .hhr-sheet { width: 100%; background: #ffffff; color: #111827; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans Bengali", "Hind Siliguri", Roboto, Helvetica, Arial, sans-serif; line-height: 1.45; }
  .hhr-accent-bar { height: 7px; width: 100%; }
  .hhr-sheet-body { padding: 18px 8px 16px; display: flex; flex-direction: column; gap: 16px; }
  .hhr-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 14px; padding-bottom: 10px; border-bottom: 1px solid #e5e7eb; }
  .hhr-brand { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: #6b7280; }
  .hhr-title { margin: 2px 0 3px; font-size: 21px; font-weight: 800; color: #111827; }
  .hhr-subtitle { margin: 0; font-size: 11.5px; color: #4b5563; }
  .hhr-meta-right { text-align: right; font-size: 10.5px; color: #4b5563; display: flex; flex-direction: column; gap: 4px; align-items: flex-end; }
  .hhr-badges { display: flex; gap: 6px; flex-wrap: wrap; }
  .hhr-badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 9.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; border: 1px solid #d1d5db; background: #f3f4f6; color: #374151; }
  .hhr-badge-active { background: #ecfdf5; border-color: #a7f3d0; color: #065f46; }
  .hhr-badge-closed { background: #f1f5f9; border-color: #cbd5e1; color: #334155; }
  .hhr-badge-voided { background: #fef2f2; border-color: #fecaca; color: #991b1b; }
  .hhr-kpis { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 9px; }
  .hhr-kpi { padding: 9px 11px; border-radius: 7px; background: #f9fafb; border: 1px solid #e5e7eb; }
  .hhr-kpi-label { font-size: 9.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #6b7280; }
  .hhr-kpi-val { font-size: 15px; font-weight: 800; color: #111827; margin-top: 2px; font-variant-numeric: tabular-nums; }
  .hhr-kpi-sub { font-size: 9.5px; color: #6b7280; }
  .hhr-section { break-inside: auto; }
  .hhr-section-title { margin: 0 0 7px; font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.07em; color: #374151; padding-bottom: 4px; border-bottom: 1.5px solid #e5e7eb; break-after: avoid; }
  .hhr-table { width: 100%; border-collapse: collapse; font-size: 10.5px; }
  .hhr-table th { text-align: left; padding: 5px 6px; background: #f3f4f6; color: #374151; font-size: 9px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; border-bottom: 1px solid #d1d5db; }
  .hhr-table td { padding: 5px 6px; border-bottom: 1px solid #e5e7eb; vertical-align: top; color: #111827; }
  .hhr-table tr { break-inside: avoid; page-break-inside: avoid; }
  .hhr-num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .hhr-pos { color: #059669; font-weight: 700; }
  .hhr-neg { color: #dc2626; font-weight: 700; }
  .hhr-muted { color: #6b7280; font-size: 9.5px; }
  .hhr-struck { text-decoration: line-through; color: #6b7280; }
  .hhr-dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; margin-right: 5px; vertical-align: middle; }
  .hhr-settle-box { margin-top: 7px; padding: 8px 10px; border-radius: 6px; background: #f9fafb; border: 1px solid #e5e7eb; font-size: 10.5px; display: flex; flex-direction: column; gap: 3px; break-inside: avoid; }
  .hhr-two-col { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; break-inside: avoid; }
  .hhr-bar-row { margin-bottom: 6px; }
  .hhr-bar-top { display: flex; justify-content: space-between; font-size: 10.5px; margin-bottom: 2px; }
  .hhr-bar-track { width: 100%; height: 6px; border-radius: 999px; background: #e5e7eb; overflow: hidden; }
  .hhr-bar-fill { height: 100%; border-radius: 999px; }
  .hhr-footer { padding-top: 8px; border-top: 1px solid #e5e7eb; display: flex; justify-content: space-between; font-size: 9.5px; color: #6b7280; break-inside: avoid; }
`

export default function HouseholdReportModal({
  detail,
  onClose,
}: HouseholdReportModalProps) {
  useModalA11y(onClose)
  const addToast = useUIStore((s) => s.addToast)
  const sheetRef = useRef<HTMLDivElement | null>(null)

  const [preset, setPreset] = useState<HouseholdPeriodPreset>('all_time')
  const [customFrom, setCustomFrom] = useState(() => {
    const d = new Date()
    d.setDate(1)
    return toISODateString(d)
  })
  const [customTo, setCustomTo] = useState(() => toISODateString(new Date()))
  const [generatedAt] = useState(() =>
    new Date().toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }),
  )

  const period = useMemo(
    () => resolveHouseholdPeriod(preset, { from: customFrom || null, to: customTo || null }),
    [preset, customFrom, customTo],
  )
  const report = useMemo(
    () => buildHouseholdAnalytics(detail, period),
    [detail, period],
  )

  const h = detail.household
  const currency = h.currency
  const fmt = (n: number) => formatMoney(n, currency)
  const accent = h.color_hex || '#4FA981'
  const memberById = useMemo(
    () => new Map(detail.members.map((m) => [m.id, m])),
    [detail.members],
  )
  const memberName = (id: string) => memberById.get(id)?.name ?? 'Unknown'
  const ledgerPayments = useMemo(
    () => report.filteredSettlements.filter((s) => s.status === 'verified' || s.status === 'voided'),
    [report.filteredSettlements],
  )

  function handleExportCsv() {
    exportHouseholdCsv(detail)
    addToast({ type: 'success', message: 'CSV exported' })
  }

  function handlePrint() {
    const sheetEl = sheetRef.current
    if (!sheetEl) {
      window.print()
      return
    }

    const iframe = document.createElement('iframe')
    iframe.setAttribute('aria-hidden', 'true')
    iframe.style.position = 'fixed'
    iframe.style.right = '0'
    iframe.style.bottom = '0'
    iframe.style.width = '0'
    iframe.style.height = '0'
    iframe.style.border = '0'
    document.body.appendChild(iframe)

    const doc = iframe.contentWindow?.document
    if (!doc) {
      document.body.removeChild(iframe)
      window.print()
      return
    }

    doc.open()
    doc.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${h.name.replace(/[<>&"]/g, '')} | Pencekeep Report</title><style>${PRINT_STYLES}</style></head><body>${sheetEl.outerHTML}</body></html>`)
    doc.close()

    const cleanup = () => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe)
    }

    window.setTimeout(() => {
      try {
        iframe.contentWindow?.focus()
        iframe.contentWindow?.print()
      } catch {
        window.print()
      } finally {
        window.setTimeout(cleanup, 1200)
      }
    }, 80)
  }

  return (
    <ModalPortal>
    <div
      className="hhr-overlay"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        className="hhr-dialog"
        variants={scaleIn}
        initial="initial"
        animate="animate"
        exit="exit"
        role="dialog"
        aria-modal="true"
        aria-label="Household Financial Report"
      >
        <div className="hhr-toolbar">
          <div className="hhr-toolbar-top">
            <h2 className="hhr-toolbar-title">
              <FileText size={16} />
              <span>Household Financial Report</span>
            </h2>
            <div className="hhr-toolbar-actions">
              <button type="button" className="hh-ghost-btn" onClick={handleExportCsv}>
                <Download size={14} /> Export CSV
              </button>
              <button
                type="button"
                className="btn-primary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 13px', fontSize: 13 }}
                onClick={handlePrint}
              >
                <Printer size={14} /> Print / Save PDF
              </button>
              <button type="button" className="hh-close" onClick={onClose} aria-label="Close">
                <X size={18} />
              </button>
            </div>
          </div>

          <div className="hhr-toolbar-controls">
            {REPORT_PRESETS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={preset === key} className={cn('hh-tab', preset === key && 'hh-tab-active')}
                style={{ padding: '4px 11px', fontSize: 12 }}
                onClick={() => setPreset(key)}
              >
                {label}
              </button>
            ))}

            {preset === 'custom' && (
              <>
                <input
                  type="date"
                  className="hh-input"
                  style={{ width: 'auto', padding: '4px 8px', fontSize: 12 }}
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  aria-label="Report start date"
                />
                <span className="hh-note">to</span>
                <input
                  type="date"
                  className="hh-input"
                  style={{ width: 'auto', padding: '4px 8px', fontSize: 12 }}
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  aria-label="Report end date"
                />
              </>
            )}
          </div>
        </div>

        <div className="hhr-stage">
          <div className="hhr-sheet" ref={sheetRef}>
            <div className="hhr-accent-bar" style={{ background: accent }} />
            <div className="hhr-sheet-body">
              {/* 1. Branded Header */}
              <div className="hhr-header">
                <div>
                  <div className="hhr-brand">Pencekeep Household Statement</div>
                  <h1 className="hhr-title">{h.name}</h1>
                  {h.description && <p className="hhr-subtitle">{h.description}</p>}
                </div>
                <div className="hhr-meta-right">
                  <div className="hhr-badges">
                    <span className={`hhr-badge ${h.status === 'disabled' ? 'hhr-badge-closed' : 'hhr-badge-active'}`}>
                      {h.status === 'disabled' ? 'Closed' : 'Active'}
                    </span>
                    <span className="hhr-badge">{currency}</span>
                  </div>
                  <span><strong>Period:</strong> {period.label}</span>
                  <span className="hhr-muted">Generated {generatedAt}</span>
                </div>
              </div>

              {/* 2. Executive KPIs */}
              <div className="hhr-kpis">
                <div className="hhr-kpi">
                  <div className="hhr-kpi-label">Total Spend</div>
                  <div className="hhr-kpi-val">{fmt(report.kpis.totalSpend)}</div>
                  <div className="hhr-kpi-sub">{report.kpis.expenseCount} shared expense{report.kpis.expenseCount === 1 ? '' : 's'}</div>
                </div>
                <div className="hhr-kpi">
                  <div className="hhr-kpi-label">Avg / Month</div>
                  <div className="hhr-kpi-val">{fmt(report.kpis.avgMonthlySpend)}</div>
                  <div className="hhr-kpi-sub">{report.kpis.activeMonths} active month{report.kpis.activeMonths === 1 ? '' : 's'}</div>
                </div>
                <div className="hhr-kpi">
                  <div className="hhr-kpi-label">Verified Settled</div>
                  <div className="hhr-kpi-val hhr-pos">{fmt(report.kpis.verifiedSettledVolume)}</div>
                  <div className="hhr-kpi-sub">{report.kpis.verifiedSettlementCount} verified payment{report.kpis.verifiedSettlementCount === 1 ? '' : 's'}</div>
                </div>
                <div className="hhr-kpi">
                  <div className="hhr-kpi-label">Outstanding Debt</div>
                  <div className={`hhr-kpi-val ${report.kpis.outstandingDebt > 0 ? 'hhr-neg' : 'hhr-pos'}`}>
                    {fmt(report.kpis.outstandingDebt)}
                  </div>
                  <div className="hhr-kpi-sub">All-time verified balances</div>
                </div>
                {report.kpis.monthlyBudget !== null && (
                  <div className="hhr-kpi">
                    <div className="hhr-kpi-label">Monthly Budget</div>
                    <div className="hhr-kpi-val">{fmt(report.kpis.monthlyBudget)}</div>
                    <div className="hhr-kpi-sub">
                      {report.kpis.budgetUtilizationPct !== null ? `${report.kpis.budgetUtilizationPct}% utilized` : '-'}
                    </div>
                  </div>
                )}
              </div>

              {/* 3. Member Balance Sheet & Settlement Instructions */}
              <div className="hhr-section">
                <h2 className="hhr-section-title">Member Balance Sheet</h2>
                <div className="hhr-table-wrap">
                <table className="hhr-table">
                  <thead>
                    <tr>
                      <th>Member</th>
                      <th>Role</th>
                      <th className="hhr-num">Paid (Period)</th>
                      <th className="hhr-num">Fair Share</th>
                      <th className="hhr-num">All-Time Net Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.members.map((m) => (
                      <tr key={m.memberId}>
                        <td>
                          <span className="hhr-dot" style={{ background: m.colorHex }} />
                          <strong>{m.name}</strong>
                          {m.status !== 'active' && (
                            <span className="hhr-muted"> ({m.status})</span>
                          )}
                        </td>
                        <td style={{ textTransform: 'capitalize' }}>{m.role}</td>
                        <td className="hhr-num">{fmt(m.paid)}</td>
                        <td className="hhr-num">{fmt(m.fairShare)}</td>
                        <td className="hhr-num">
                          <span
                            className={
                              m.verifiedBalanceAllTime > 0
                                ? 'hhr-pos'
                                : m.verifiedBalanceAllTime < 0
                                  ? 'hhr-neg'
                                  : ''
                            }
                          >
                            {m.verifiedBalanceAllTime > 0
                              ? `Owed ${fmt(m.verifiedBalanceAllTime)}`
                              : m.verifiedBalanceAllTime < 0
                                ? `Owes ${fmt(-m.verifiedBalanceAllTime)}`
                                : 'Settled'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>

                <div className="hhr-settle-box">
                  <strong>To Settle Up (Verified Balances):</strong>
                  {report.settlementInstructions.length === 0 ? (
                    <span className="hhr-pos">Everyone is completely settled up.</span>
                  ) : (
                    report.settlementInstructions.map((t) => (
                      <div key={`${t.fromId}-${t.toId}`}>
                        <span className="hhr-dot" style={{ background: t.fromColor }} />
                        <strong>{t.fromName}</strong> →{' '}
                        <span className="hhr-dot" style={{ background: t.toColor }} />
                        <strong>{t.toName}</strong>:{' '}
                        <strong>{fmt(t.amount)}</strong>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* 4. Category & Payment Method Proportion Bars */}
              {(report.categories.length > 0 || report.paymentMethods.length > 0) && (
                <div className="hhr-two-col">
                  <div className="hhr-section">
                    <h2 className="hhr-section-title">Category Breakdown</h2>
                    {report.categories.length === 0 ? (
                      <p className="hhr-muted">No expenses in this period.</p>
                    ) : (
                      report.categories.map((c) => (
                        <div key={c.name} className="hhr-bar-row">
                          <div className="hhr-bar-top">
                            <span>{c.name}</span>
                            <span><strong>{fmt(c.amount)}</strong> ({c.pct}%)</span>
                          </div>
                          <div className="hhr-bar-track">
                            <div
                              className="hhr-bar-fill"
                              style={{ width: `${Math.min(100, c.pct)}%`, background: c.color }}
                            />
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="hhr-section">
                    <h2 className="hhr-section-title">Payment Methods</h2>
                    {report.paymentMethods.length === 0 ? (
                      <p className="hhr-muted">No expenses in this period.</p>
                    ) : (
                      report.paymentMethods.map((pm) => (
                        <div key={pm.name} className="hhr-bar-row">
                          <div className="hhr-bar-top">
                            <span>{pm.name} ({pm.count})</span>
                            <span><strong>{fmt(pm.amount)}</strong> ({pm.pct}%)</span>
                          </div>
                          <div className="hhr-bar-track">
                            <div
                              className="hhr-bar-fill"
                              style={{ width: `${Math.min(100, pm.pct)}%`, background: pm.color }}
                            />
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* 5. Itemized Expense Ledger */}
              <div className="hhr-section">
                <h2 className="hhr-section-title">
                  Itemized Expense Ledger ({report.filteredExpenses.length})
                </h2>
                {report.filteredExpenses.length === 0 ? (
                  <p className="hhr-muted">No shared expenses recorded in {period.label}.</p>
                ) : (
                  <div className="hhr-table-wrap">
                  <table className="hhr-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Description</th>
                        <th>Category / Method</th>
                        <th>Paid By</th>
                        <th>Splits</th>
                        <th className="hhr-num">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.filteredExpenses.map((e) => {
                        const payer = memberById.get(e.paid_by)
                        const loggerName = resolveLogger(e.created_by, payer, detail.members)
                        return (
                          <tr key={e.id}>
                            <td style={{ whiteSpace: 'nowrap' }}>{formatDate(e.expense_date)}</td>
                            <td>
                              <strong>{e.description}</strong>
                              {loggerName && (
                                <div className="hhr-muted">Logged by {loggerName}</div>
                              )}
                              {e.notes && <div className="hhr-muted">{e.notes}</div>}
                            </td>
                            <td>
                              <div>{e.category ?? 'Uncategorized'}</div>
                              {e.payment_method && <div className="hhr-muted">{e.payment_method}</div>}
                            </td>
                            <td>{payer?.name ?? 'Unknown'}</td>
                            <td className="hhr-muted">
                              {e.splits.map((s) => `${memberName(s.member_id)}: ${fmt(s.share)}`).join(', ')}
                            </td>
                            <td className="hhr-num"><strong>{fmt(e.amount)}</strong></td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                  </div>
                )}
              </div>

              {/* 6. Verified & Voided Payment Ledger */}
              <div className="hhr-section">
                <h2 className="hhr-section-title">
                  Verified & Voided Payment Ledger ({ledgerPayments.length})
                </h2>
                {ledgerPayments.length === 0 ? (
                  <p className="hhr-muted">No verified or voided payments in {period.label}.</p>
                ) : (
                  <div className="hhr-table-wrap">
                  <table className="hhr-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Transfer</th>
                        <th>Method / TrxID</th>
                        <th>Status</th>
                        <th>Audit Notes</th>
                        <th className="hhr-num">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ledgerPayments.map((s) => {
                        const isVoided = s.status === 'voided'
                        return (
                          <tr key={s.id}>
                            <td style={{ whiteSpace: 'nowrap' }}>{formatDate(s.settled_on)}</td>
                            <td className={isVoided ? 'hhr-struck' : undefined}>
                              {memberName(s.from_member)} → {memberName(s.to_member)}
                            </td>
                            <td>
                              <div>{s.payment_method ?? '-'}</div>
                              {s.reference_code && <div className="hhr-muted">TrxID: {s.reference_code}</div>}
                            </td>
                            <td>
                              <span className={`hhr-badge ${isVoided ? 'hhr-badge-voided' : 'hhr-badge-active'}`}>
                                {s.status}
                              </span>
                              {s.verified_by_proxy && (
                                <span className="hhr-badge" style={{ marginLeft: 4 }}>Proxy</span>
                              )}
                            </td>
                            <td className="hhr-muted">
                              {isVoided
                                ? `Voided: ${s.void_reason ?? '-'}`
                                : s.verified_at
                                  ? `Verified ${formatDate(s.verified_at)}`
                                  : 'Verified'}
                              {s.extra_kept > 0 ? ` · ${fmt(s.extra_kept)} extra kept with consent` : ''}
                              {s.note ? ` · ${s.note}` : ''}
                            </td>
                            <td className={`hhr-num ${isVoided ? 'hhr-struck' : ''}`}>
                              <strong>{fmt(s.amount)}</strong>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                  </div>
                )}
              </div>

              <div className="hhr-footer">
                <span>Pencekeep · Household Financial Report</span>
                <span>Currency: {currency} · Balances reflect verified payments only</span>
              </div>
            </div>
          </div>
        </div>
      </motion.div>
    </div>
    </ModalPortal>
  )
}
