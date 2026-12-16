import type { AppNotification } from '@/types/notification.types'

export type NotificationTab = 'action' | 'all'

export function isActionNeededNotification(n: Pick<AppNotification, 'is_actionable' | 'resolved_at'>): boolean {
  return n.is_actionable && !n.resolved_at
}

export function filterNotifications(
  notifications: AppNotification[],
  tab: NotificationTab,
): AppNotification[] {
  const sorted = [...notifications].sort((a, b) => b.created_at.localeCompare(a.created_at))
  if (tab === 'action') {
    return sorted.filter(isActionNeededNotification)
  }
  return sorted
}

export function countUnreadNotifications(notifications: Pick<AppNotification, 'read_at'>[]): number {
  return notifications.filter((n) => !n.read_at).length
}

export function countActionNeededNotifications(
  notifications: Pick<AppNotification, 'is_actionable' | 'resolved_at'>[],
): number {
  return notifications.filter(isActionNeededNotification).length
}
