import { describe, expect, it } from 'vitest'
import {
  countActionNeededNotifications,
  countUnreadNotifications,
  filterNotifications,
} from './notifications'
import type { AppNotification } from '@/types/notification.types'

const SAMPLE: AppNotification[] = [
  {
    id: 'n1',
    user_id: 'u1',
    household_id: 'h1',
    type: 'settlement_pending',
    title: 'Verify payment',
    body: 'Sara paid £42.50',
    entity_type: 'settlement',
    entity_id: 's1',
    action_url: '/household/h1',
    is_actionable: true,
    read_at: null,
    resolved_at: null,
    created_at: '2026-09-18T12:00:00Z',
  },
  {
    id: 'n2',
    user_id: 'u1',
    household_id: 'h1',
    type: 'settlement_pending',
    title: 'Already verified',
    body: 'Tom paid £100',
    entity_type: 'settlement',
    entity_id: 's2',
    action_url: '/household/h1',
    is_actionable: true,
    read_at: '2026-09-11T09:00:00Z',
    resolved_at: '2026-09-11T09:01:00Z',
    created_at: '2026-09-10T11:30:00Z',
  },
  {
    id: 'n3',
    user_id: 'u1',
    household_id: 'h1',
    type: 'member_joined',
    title: 'New member',
    body: 'Alex joined',
    entity_type: 'member',
    entity_id: 'm4',
    action_url: '/household/h1',
    is_actionable: false,
    read_at: null,
    resolved_at: null,
    created_at: '2026-09-19T08:00:00Z',
  },
]

describe('notifications helpers', () => {
  it('counts unread and unresolved actionable notifications accurately', () => {
    expect(countUnreadNotifications(SAMPLE)).toBe(2)
    expect(countActionNeededNotifications(SAMPLE)).toBe(1)
  })

  it('filters Action Needed vs All and sorts newest-first', () => {
    const all = filterNotifications(SAMPLE, 'all')
    expect(all.map((n) => n.id)).toEqual(['n3', 'n1', 'n2'])

    const actionOnly = filterNotifications(SAMPLE, 'action')
    expect(actionOnly.map((n) => n.id)).toEqual(['n1'])
  })
})
