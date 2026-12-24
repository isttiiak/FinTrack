import type { CsvField, CsvMapping } from '@/lib/csvMapping'
import type { DateOrder } from '@/lib/flexibleDate'
import './CsvMappingPanel.css'

const FIELD_LABELS: [CsvField, string][] = [
  ['date', 'Date'],
  ['description', 'Description'],
  ['amount', 'Amount'],
  ['moneyOut', 'Money out (debit)'],
  ['moneyIn', 'Money in (credit)'],
  ['type', 'Type'],
  ['category', 'Category'],
  ['method', 'Payment method'],
  ['account', 'Account'],
]

interface CsvMappingPanelProps {
  headers: string[]
  mapping: CsvMapping
  showSign: boolean
  onChange: (next: CsvMapping) => void
}

export default function CsvMappingPanel({ headers, mapping, showSign, onChange }: CsvMappingPanelProps) {
  function setColumn(field: CsvField, header: string) {
    onChange({ ...mapping, columns: { ...mapping.columns, [field]: header || undefined } })
  }

  return (
    <div className="csvmap">
      <p className="csvmap-title">Match the columns in your file</p>
      <p className="csvmap-hint">We filled in what we recognised. Use Amount, or Money out and Money in if your bank splits them.</p>
      <div className="csvmap-grid">
        {FIELD_LABELS.map(([field, label]) => (
          <label key={field} className="csvmap-field">
            <span>{label}</span>
            <select value={mapping.columns[field] ?? ''} onChange={(e) => setColumn(field, e.target.value)}>
              <option value="">Not in this file</option>
              {headers.map((h) => <option key={h} value={h}>{h}</option>)}
            </select>
          </label>
        ))}
        <label className="csvmap-field">
          <span>Date order</span>
          <select value={mapping.dateOrder} onChange={(e) => onChange({ ...mapping, dateOrder: e.target.value as DateOrder })}>
            <option value="DMY">Day first (25/12/2026)</option>
            <option value="MDY">Month first (12/25/2026)</option>
          </select>
        </label>
        {showSign && (
          <label className="csvmap-field">
            <span>Negative amounts are</span>
            <select
              value={mapping.negativeIs}
              onChange={(e) => onChange({ ...mapping, negativeIs: e.target.value as CsvMapping['negativeIs'] })}
            >
              <option value="Expense">Money out</option>
              <option value="Income">Money in</option>
            </select>
          </label>
        )}
      </div>
    </div>
  )
}
