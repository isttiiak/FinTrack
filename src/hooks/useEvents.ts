import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase, fetchAllRows } from '@/lib/supabase'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'
import { useUIStore } from '@/stores/uiStore'
import type { FinEvent, FinEventInput } from '@/types/event.types'

function sortEvents(list: FinEvent[]): FinEvent[] {
  return [...list].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'active' ? -1 : 1
    return b.start_date.localeCompare(a.start_date) || b.created_at.localeCompare(a.created_at)
  })
}

export function useEvents() {
  const userId = useAuthStore((s) => s.user?.id)
  const isDemo = useDemoStore((s) => s.isDemo)

  return useQuery({
    queryKey: ['events', userId],
    enabled: isDemo || !!userId,
    queryFn: async (): Promise<FinEvent[]> => {
      if (isDemo) {
        return sortEvents(useDemoStore.getState().events)
      }

      const rows = await fetchAllRows<FinEvent>((f, t) =>
        supabase
          .from('events')
          .select('*')
          .eq('user_id', userId!)
          .order('status', { ascending: true })
          .order('start_date', { ascending: false })
          .order('created_at', { ascending: false })
          .order('id')
          .range(f, t),
      )
      return sortEvents(rows)
    },
  })
}

export function useCreateEvent() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)

  return useMutation({
    mutationFn: async (input: FinEventInput): Promise<FinEvent> => {
      if (useDemoStore.getState().isDemo) {
        const created: FinEvent = {
          ...input,
          id: `demo-ev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          user_id: 'demo',
          created_at: new Date().toISOString(),
        }
        useDemoStore.getState().addEvent(created)
        return created
      }
      const { data, error } = await supabase
        .from('events')
        .insert({ ...input, user_id: userId! })
        .select()
        .single()
      if (error) throw error
      return data as FinEvent
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['events'] })
      addToast({ type: 'success', message: 'Event created' })
    },
    onError: (err: Error) => {
      addToast({ type: 'error', message: err.message })
    },
  })
}

export function useUpdateEvent() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)

  return useMutation({
    mutationFn: async ({ id, ...fields }: Partial<FinEventInput> & { id: string }): Promise<FinEvent> => {
      if (useDemoStore.getState().isDemo) {
        const updated = useDemoStore.getState().updateEvent(id, fields)
        if (!updated) throw new Error('Event not found')
        return updated
      }
      const { data, error } = await supabase
        .from('events')
        .update(fields)
        .eq('id', id)
        .eq('user_id', userId!)
        .select()
        .single()
      if (error) throw error
      return data as FinEvent
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['events'] })
      qc.invalidateQueries({ queryKey: ['expenses'] })
      addToast({ type: 'success', message: 'Event updated' })
    },
    onError: (err: Error) => {
      addToast({ type: 'error', message: err.message })
    },
  })
}

export function useDeleteEvent() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)

  return useMutation({
    mutationFn: async (id: string) => {
      if (useDemoStore.getState().isDemo) {
        useDemoStore.getState().removeEvent(id)
        return
      }
      const { error } = await supabase
        .from('events')
        .delete()
        .eq('id', id)
        .eq('user_id', userId!)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['events'] })
      qc.invalidateQueries({ queryKey: ['expenses'] })
      addToast({ type: 'success', message: 'Event deleted' })
    },
    onError: (err: Error) => {
      addToast({ type: 'error', message: err.message })
    },
  })
}
