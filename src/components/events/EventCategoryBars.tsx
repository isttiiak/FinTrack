import type { EventCategorySlice } from '@/lib/events'
import { formatCurrency } from '@/lib/utils'

interface EventCategoryBarsProps {
  slices: EventCategorySlice[]
  limit?: number
  onSelect: (name: string) => void
}

/** Each category as a labelled bar; pressing one opens its transactions */
export default function EventCategoryBars({ slices, limit, onSelect }: EventCategoryBarsProps) {
  const shown = limit ? slices.slice(0, limit) : slices
  const hidden = slices.length - shown.length

  return (
    <div className="edp-bars">
      {shown.map((slice) => (
        <button
          key={slice.name}
          type="button"
          className="edp-bar-row"
          onClick={() => onSelect(slice.name)}
          title={`See ${slice.name} transactions`}
        >
          <span className="edp-bar-text">
            <span className="edp-truncate">{slice.name}</span>
            <span className="edp-bar-num">
              {formatCurrency(slice.amount)} <span className="edp-detail">{slice.pct}%</span>
            </span>
          </span>
          <span className="edp-bar-track">
            <span className="edp-bar-fill" style={{ width: `${slice.pct}%`, backgroundColor: slice.color }} />
          </span>
        </button>
      ))}
      {hidden > 0 && <div className="edp-detail">and {hidden} more</div>}
    </div>
  )
}
