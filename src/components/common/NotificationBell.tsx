import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from '@tanstack/react-router'
import { Bell, CalendarClock, CheckCheck, X } from 'lucide-react'
import { useMarkNotificationsRead, useNotifications } from '@/hooks/useNotifications'
import {
  countActionNeededNotifications,
  countUnreadNotifications,
  filterNotifications,
  isActionNeededNotification,
  type NotificationTab,
} from '@/lib/notifications'
import { useReminders } from '@/hooks/useReminders'
import type { Reminder } from '@/lib/reminders'
import { cn, relativeTime } from '@/lib/utils'
import { useUIStore } from '@/stores/uiStore'
import type { AppNotification } from '@/types/notification.types'
import './NotificationBell.css'

interface NotificationBellProps {
  variant?: 'topbar' | 'sidebar'
  className?: string
}

export default function NotificationBell({
  variant = 'topbar',
  className,
}: NotificationBellProps) {
  const navigate = useNavigate()
  const setSidebarOpen = useUIStore((s) => s.setSidebarOpen)
  const { data: notifications = [] } = useNotifications()
  const { mutate: markRead, isPending: marking } = useMarkNotificationsRead()

  const { reminders, unseenCount, markSeen } = useReminders()

  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<NotificationTab>('all')

  const unreadCount = useMemo(() => countUnreadNotifications(notifications), [notifications])
  const actionCount = useMemo(() => countActionNeededNotifications(notifications), [notifications])
  const visibleList = useMemo(
    () => filterNotifications(notifications, tab),
    [notifications, tab],
  )

  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  function handleSelectNotification(n: AppNotification) {
    if (!n.read_at) {
      markRead([n.id])
    }
    setOpen(false)
    setSidebarOpen(false)

    if (n.household_id) {
      const wantsSettings = Boolean(n.action_url && n.action_url.endsWith('/settings'))
      if (wantsSettings) {
        navigate({ to: '/household/$householdId/settings', params: { householdId: n.household_id } })
      } else {
        navigate({ to: '/household/$householdId', params: { householdId: n.household_id } })
      }
      return
    }
    if (n.action_url === '/household') {
      navigate({ to: '/household' })
    }
  }

  function handleOpen() {
    setOpen(true)
    if (unseenCount > 0) markSeen()
  }

  function handleSelectReminder(r: Reminder) {
    setOpen(false)
    setSidebarOpen(false)
    if (r.personId) navigate({ to: '/ledger/$personId', params: { personId: r.personId } })
    else navigate({ to: '/settings/recurring' })
  }

  const badgeCount = unreadCount + unseenCount
  const badgeLabel = badgeCount > 99 ? '99+' : String(badgeCount)

  return (
    <>
      {variant === 'sidebar' ? (
        <button
          type="button"
          className={cn('sidebar-nav-item sidebar-nav-item-btn', open && 'calc-toggle-btn-active', className)}
          onClick={handleOpen}
          aria-label={badgeCount > 0 ? `Notifications (${badgeCount} unread)` : 'Notifications'}
        >
          <Bell size={18} />
          <span>Notifications</span>
          {badgeCount > 0 && <span className="notif-sidebar-pill">{badgeLabel}</span>}
        </button>
      ) : (
        <button
          type="button"
          className={cn('topbar-calc-btn notif-topbar-btn', open && 'calc-toggle-btn-active', className)}
          onClick={handleOpen}
          aria-label={badgeCount > 0 ? `Notifications (${badgeCount} unread)` : 'Notifications'}
          title="Notifications"
        >
          <Bell size={19} />
          {badgeCount > 0 && <span className="notif-dot-badge">{badgeLabel}</span>}
        </button>
      )}

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="notif-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget) setOpen(false)
            }}
          >
            <div className="notif-drawer" role="dialog" aria-modal="true" aria-label="Notifications">
              <div className="notif-head">
                <div className="notif-head-top">
                  <h2 className="notif-title">
                    <Bell size={16} />
                    <span>Notifications</span>
                  </h2>
                  <div className="notif-head-actions">
                    <button
                      type="button"
                      className="notif-mark-btn"
                      disabled={unreadCount === 0 || marking}
                      onClick={() => markRead(null)}
                    >
                      <CheckCheck size={12} />
                      Mark all read
                    </button>
                    <button
                      type="button"
                      className="notif-close-btn"
                      onClick={() => setOpen(false)}
                      aria-label="Close notifications"
                    >
                      <X size={18} />
                    </button>
                  </div>
                </div>

                <div className="notif-tabs" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'action'}
                    className={cn('notif-tab', tab === 'action' && 'notif-tab-active')}
                    onClick={() => setTab('action')}
                  >
                    <span>Action Needed</span>
                    {actionCount > 0 && <span className="notif-tab-count">{actionCount}</span>}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'all'}
                    className={cn('notif-tab', tab === 'all' && 'notif-tab-active')}
                    onClick={() => setTab('all')}
                  >
                    <span>All ({notifications.length})</span>
                  </button>
                </div>
              </div>

              <div className="notif-list">
                {reminders.length > 0 && (
                  <section className="notif-reminders" aria-label="Coming up">
                    <h3 className="notif-reminders-title"><CalendarClock size={13} /> Coming up</h3>
                    {reminders.map((r) => (
                      <button key={r.id} type="button" className="notif-reminder" onClick={() => handleSelectReminder(r)}>
                        <span className="notif-reminder-name">{r.title}</span>
                        <span className={cn('notif-reminder-detail', r.overdue && 'notif-reminder-overdue')}>{r.detail}</span>
                      </button>
                    ))}
                  </section>
                )}
                {visibleList.length === 0 ? (reminders.length > 0 ? null : (
                  <div className="notif-empty">
                    <Bell size={26} style={{ opacity: 0.45 }} />
                    <span>
                      {tab === 'action'
                        ? 'No pending approvals or verifications right now.'
                        : 'No notifications yet.'}
                    </span>
                  </div>
                )) : (
                  visibleList.map((n) => {
                    const needsAction = isActionNeededNotification(n)
                    return (
                      <button
                        key={n.id}
                        type="button"
                        className={cn('notif-item', !n.read_at && 'notif-item-unread')}
                        onClick={() => handleSelectNotification(n)}
                      >
                        <div className="notif-item-top">
                          <span className="notif-item-title">
                            {!n.read_at && <span className="notif-unread-dot" />}
                            <span>{n.title}</span>
                          </span>
                        </div>
                        <div className="notif-item-body">{n.body}</div>
                        <div className="notif-item-foot">
                          <span>{relativeTime(n.created_at)}</span>
                          {needsAction ? (
                            <span className="notif-pill-action">Action needed</span>
                          ) : n.is_actionable && n.resolved_at ? (
                            <span className="notif-pill-resolved">Resolved</span>
                          ) : null}
                        </div>
                      </button>
                    )
                  })
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
