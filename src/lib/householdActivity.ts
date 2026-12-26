import type { HouseholdActivity, HouseholdSettlement, PaymentRequest } from '@/types/household.types'

type Tone = 'pending' | 'verified' | 'voided' | 'plain'
export interface ActivityState { label: string; tone: Tone }

const EVENT_LABELS: Record<string, string> = {
  household_created: 'Created',
  household_disabled: 'Closed',
  household_reopened: 'Re-opened',
  settings_updated: 'Settings',
  invite_code_updated: 'Invite',
  member_joined: 'Joined',
  member_left: 'Left',
  member_removed: 'Removed',
  member_unlinked: 'Unlinked',
  member_role_changed: 'Role',
  ownership_transferred: 'Ownership',
  expense_created: 'Expense',
  expense_updated: 'Edited',
  expense_deleted: 'Deleted',
  expense_edit_requested: 'Edit Request',
  expense_edit_approved: 'Approved',
  expense_edit_declined: 'Declined',
  settlement_submitted: 'Payment',
  settlement_changed: 'Changed',
  settlement_verified: 'Verified',
  settlement_rejected: 'Rejected',
  settlement_cancelled: 'Cancelled',
  settlement_voided: 'Voided',
  settlement_extra_kept: 'Extra Kept',
  payment_requested: 'Request',
  payment_request_cancelled: 'Cancelled',
  payment_request_declined: 'Declined',
  payment_request_closed: 'Closed',
}

/**
 * The badge for one line of the history. A line never changes, but a payment or request it started does, so those two
 * show where it stands now. Closing one is always logged; without such a line, a newer one took its place.
 */
export function activityState(
  act: Pick<HouseholdActivity, 'action' | 'entity_id'>,
  activity: Pick<HouseholdActivity, 'action' | 'entity_id'>[],
  settlements: Pick<HouseholdSettlement, 'id' | 'status' | 'request_id'>[],
  requests: Pick<PaymentRequest, 'id' | 'status'>[],
): ActivityState {
  const logged = (action: string) => activity.some((a) => a.action === action && a.entity_id === act.entity_id)

  if (act.action === 'settlement_submitted') {
    switch (settlements.find((s) => s.id === act.entity_id)?.status) {
      case 'pending': return { label: 'Waiting', tone: 'pending' }
      case 'verified': return { label: 'Verified', tone: 'verified' }
      case 'rejected': return { label: 'Rejected', tone: 'voided' }
      case 'voided': return { label: 'Voided', tone: 'voided' }
      case 'cancelled': return { label: logged('settlement_cancelled') ? 'Cancelled' : 'Replaced', tone: 'plain' }
    }
  }
  if (act.action === 'payment_requested') {
    const request = requests.find((r) => r.id === act.entity_id)
    switch (request?.status) {
      case 'open':
        return settlements.some((s) => s.request_id === request.id && s.status === 'pending')
          ? { label: 'Payment sent', tone: 'pending' }
          : { label: 'Waiting', tone: 'pending' }
      case 'fulfilled': return { label: 'Paid', tone: 'verified' }
      case 'declined': return { label: 'Declined', tone: 'voided' }
      case 'cancelled':
        if (logged('payment_request_cancelled')) return { label: 'Cancelled', tone: 'plain' }
        return { label: logged('payment_request_closed') ? 'Settled' : 'Replaced', tone: 'plain' }
    }
  }
  return { label: EVENT_LABELS[act.action] ?? 'Audit', tone: 'plain' }
}

/** Older text says "(pending verification)" for good. The badge says what is true now. */
export function activityText(act: Pick<HouseholdActivity, 'action' | 'summary'>): string {
  return act.action === 'settlement_submitted' ? act.summary.replace(' (pending verification)', '') : act.summary
}
