interface MonthPickerProps {
  value: string
  onChange: (v: string) => void
}

const VALID_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

export default function MonthPicker({ value, onChange }: MonthPickerProps) {
  return (
    <div className="month-picker">
      <input
        type="month"
        value={value}
        onChange={(e) => {
          const next = e.target.value
          if (VALID_MONTH_RE.test(next)) onChange(next)
        }}
        className="month-input"
        aria-label="Month"
      />
    </div>
  )
}
