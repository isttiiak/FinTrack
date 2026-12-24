import { Home } from 'lucide-react'

interface HouseholdShareToggleProps {
  included: boolean
  onChange: (included: boolean) => void
}

export default function HouseholdShareToggle({ included, onChange }: HouseholdShareToggleProps) {
  return (
    <button
      type="button"
      className={`aih-source-toggle${included ? ' aih-source-toggle-active' : ''}`}
      aria-pressed={included}
      title="Count your share of household expenses as your spending"
      onClick={() => onChange(!included)}
    >
      <Home size={12} /> Household share
    </button>
  )
}
