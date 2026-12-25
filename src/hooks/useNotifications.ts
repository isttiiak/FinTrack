import { useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'
import { useUIStore } from '@/stores/uiStore'
import type { AppNotification } from '@/types/notification.types'

function isNotificationsMissing(err: unknown): boolean {
  const msg = (err as { message?: string } | null)?.message ?? ''
  return /notifications|schema cache/i.test(msg) && /could not find|does not exist|schema cache/i.test(msg)
}

export function useNotifications() {
  const userId = useAuthStore((s) => s.user?.id)
  const isDemo = useDemoStore((s) => s.isDemo)
  const demoNotifications = useDemoStore((s) => s.notifications)

  return useQuery({
    queryKey: ['notifications', userId, isDemo, isDemo ? demoNotifications.length : 0],
    enabled: isDemo || !!userId,
    queryFn: async (): Promise<AppNotification[]> => {
      if (isDemo) {
        return [...useDemoStore.getState().notifications].sort((a, b) =>
          b.created_at.localeCompare(a.created_at),
        )
      }
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('user_id', userId!)
        .order('created_at', { ascending: false })
        .limit(100)
      if (error) {
        if (isNotificationsMissing(error)) return []
        throw error
      }
      return (data ?? []) as AppNotification[]
    },
  })
}

export function useMarkNotificationsRead() {
  const qc = useQueryClient()
  const addToast = useUIStore((s) => s.addToast)

  return useMutation({
    mutationFn: async (ids?: string[] | null) => {
      if (useDemoStore.getState().isDemo) {
        useDemoStore.getState().markNotificationsRead(ids ?? null)
        return
      }
      const { error } = await supabase.rpc('mark_notifications_read', {
        p_ids: ids && ids.length > 0 ? ids : null,
      })
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] })
    },
    onError: (err: Error) => {
      addToast({ type: 'error', message: err.message })
    },
  })
}

/**
 * Mount once inside AppShell to subscribe to real-time notification inserts/updates
 * and household table changes for live badge counts, toast alerts, and cache refreshes.
 */
export function useNotificationsRealtime() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const isDemo = useDemoStore((s) => s.isDemo)
  const addToast = useUIStore((s) => s.addToast)

  useEffect(() => {
    if (isDemo || !userId) return

    const refreshHouseholdCaches = () => {
      qc.invalidateQueries({ queryKey: ['household'] })
      qc.invalidateQueries({ queryKey: ['household-hub-summaries'] })
      qc.invalidateQueries({ queryKey: ['households'] })
    }

    const channel = supabase
      .channel(`pencekeep-live-${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const row = payload.new as Partial<AppNotification> | undefined
          qc.invalidateQueries({ queryKey: ['notifications'] })
          refreshHouseholdCaches()
          if (row?.title) {
            addToast({ type: 'info', message: row.title })
          }
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        () => {
          qc.invalidateQueries({ queryKey: ['notifications'] })
        },
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'household_settlements' }, refreshHouseholdCaches)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'household_payment_requests' }, refreshHouseholdCaches)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shared_expenses' }, refreshHouseholdCaches)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'household_expense_edit_requests' }, refreshHouseholdCaches)
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [isDemo, userId, qc, addToast])
}
