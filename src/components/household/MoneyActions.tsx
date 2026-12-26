import { formatMoney } from '@/lib/household'
import { isRequestAnswered, minutesUntilReminder } from '@/lib/householdPending'
import { useCancelPaymentRequest, useCancelSettlement, useRemindPaymentRequest } from '@/hooks/useHousehold'
import { useConfirmStore } from '@/stores/confirmStore'
import type { SettleFormInitial } from './SettleForm'
import type { Household, HouseholdMember, HouseholdSettlement, PaymentRequest } from '@/types/household.types'

const small = { padding: '6px 10px', fontSize: 12 }

interface CommonProps {
  household: Household
  members: HouseholdMember[]
  meId: string | null
  isAdmin: boolean
}

/** Change or cancel a payment nobody has confirmed yet: for the payer, or an admin when the payer is offline. */
export function WaitingPaymentActions({ payment, household, members, meId, isAdmin, onChange }: CommonProps & {
  payment: HouseholdSettlement
  onChange: (initial: SettleFormInitial) => void
}) {
  const confirm = useConfirmStore((s) => s.confirm)
  const { mutateAsync: cancel, isPending } = useCancelSettlement()
  const payer = members.find((m) => m.id === payment.from_member)
  const receiver = members.find((m) => m.id === payment.to_member)
  const isMine = payment.from_member === meId || (isAdmin && payer?.user_id === null)
  if (payment.status !== 'pending' || household.status !== 'active' || !isMine) return null

  async function handleCancel() {
    const ok = await confirm({
      title: 'Cancel this payment?',
      description: `${receiver?.id === meId ? 'You' : receiver?.name ?? 'The receiver'} will no longer be asked to confirm it. Balances stay the same.`,
      itemName: formatMoney(payment.amount, household.currency),
      confirmLabel: 'Cancel payment',
    })
    if (!ok) return
    try {
      await cancel({ id: payment.id, household_id: household.id })
    } catch {
      // Toast handled by hook
    }
  }

  return (
    <>
      {payer?.status === 'active' && receiver?.status === 'active' && (
        <button
          type="button"
          className="hh-ghost-btn"
          style={small}
          onClick={() => onChange({ from: payment.from_member, to: payment.to_member, amount: payment.amount, changing: payment })}
        >
          Change payment
        </button>
      )}
      <button type="button" className="hh-ghost-btn hh-danger" style={small} disabled={isPending} onClick={handleCancel}>
        Cancel payment
      </button>
    </>
  )
}

/** Remind, change or cancel an open request: for the person who asked. Admins can cancel anyone's. */
export function RequestActions({ request, settlements, household, members, meId, isAdmin, onChange }: CommonProps & {
  request: PaymentRequest
  settlements: HouseholdSettlement[]
  onChange: (initial: { fromMember: string; amount: number }) => void
}) {
  const { mutate: cancel, isPending: cancelling } = useCancelPaymentRequest()
  const { mutate: remind, isPending: reminding } = useRemindPaymentRequest()
  const payer = members.find((m) => m.id === request.from_member)
  const isMine = request.to_member === meId
  const canCancel = isMine || (isAdmin && request.from_member !== meId)
  if (request.status !== 'open' || household.status !== 'active' || !canCancel) return null

  const canAskAgain = isMine && payer?.status === 'active' && !isRequestAnswered(request, settlements)
  const wait = minutesUntilReminder(request)

  return (
    <>
      {canAskAgain && payer.user_id !== null && (
        <button
          type="button"
          className="hh-ghost-btn"
          style={small}
          disabled={reminding || wait > 0}
          onClick={() => remind({ id: request.id, household_id: household.id })}
        >
          {wait > 0 ? `Remind in ${wait} min` : 'Remind'}
        </button>
      )}
      {canAskAgain && (
        <button
          type="button"
          className="hh-ghost-btn"
          style={small}
          onClick={() => onChange({ fromMember: request.from_member, amount: request.amount })}
        >
          Change request
        </button>
      )}
      <button
        type="button"
        className="hh-ghost-btn hh-danger"
        style={small}
        disabled={cancelling}
        onClick={() => cancel({ id: request.id, household_id: household.id })}
      >
        Cancel request
      </button>
    </>
  )
}
