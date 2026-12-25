import type { HouseholdSettlement } from '@/types/household.types'

interface VerifyExtraProps {
  settlement: Pick<HouseholdSettlement, 'id' | 'extra_kept'>
  // How much of the payment is above what is owed right now
  extra: number
  payerName: string
  receiverName: string
  fmt: (n: number) => string
  keep: boolean
  onChange: (keep: boolean) => void
}

// Shown to whoever verifies a payment that is more than what was owed. The payer
// chose first; the receiver can only accept that offer or turn it down.
export default function VerifyExtra({ settlement, extra, payerName, receiverName, fmt, keep, onChange }: VerifyExtraProps) {
  if (extra <= 0) return null
  const offered = Math.min(settlement.extra_kept, extra)
  const owes = receiverName === 'You' ? 'You will owe' : `${receiverName} will owe`

  if (offered <= 0) {
    return (
      <div className="hh-warn-note">
        This is {fmt(extra)} more than owed. {owes} it back to {payerName}.
      </div>
    )
  }
  return (
    <div className="hh-extra">
      <label className="hh-bridge-check">
        <input type="checkbox" checked={keep} onChange={(e) => onChange(e.target.checked)} />
        <span>Accept the extra {fmt(offered)}, so nobody owes it</span>
      </label>
      <span className="hh-note">
        {keep
          ? `${payerName} agreed to pay it to settle with a round amount.`
          : `${owes} ${fmt(extra)} back to ${payerName}.`}
      </span>
    </div>
  )
}
