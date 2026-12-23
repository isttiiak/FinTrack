import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase, fetchAllRows } from '@/lib/supabase'
import { safeEventColor } from '@/lib/events'
import { toISODateString } from '@/lib/utils'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'
import { useUIStore } from '@/stores/uiStore'
import type { FinEvent, FinEventInput } from '@/types/event.types'
import type { Category } from '@/types/expense.types'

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
    queryKey: ['events', userId, isDemo],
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
      if (!userId) throw new Error('You must be signed in')
      const { data, error } = await supabase
        .from('events')
        .insert({ ...input, user_id: userId })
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
      if (!userId) throw new Error('You must be signed in')
      const { data, error } = await supabase
        .from('events')
        .update(fields)
        .eq('id', id)
        .eq('user_id', userId)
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
      if (!userId) throw new Error('You must be signed in')
      const { error } = await supabase
        .from('events')
        .delete()
        .eq('id', id)
        .eq('user_id', userId)
      if (error) throw error
    },
    onSuccess: async (_data, deletedId) => {
      qc.setQueriesData<FinEvent[]>(
        { queryKey: ['events'] },
        (old) => old?.filter((e) => e.id !== deletedId),
      )
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['events'] }),
        qc.invalidateQueries({ queryKey: ['expenses'] }),
        qc.invalidateQueries({ queryKey: ['categories'] }),
      ])
      addToast({ type: 'success', message: 'Event deleted' })
    },
    onError: (err: Error) => {
      addToast({ type: 'error', message: err.message })
    },
  })
}

export function useDuplicateEvent() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)

  return useMutation({
    mutationFn: async (source: FinEvent): Promise<FinEvent> => {
      const payload: FinEventInput = {
        name: `${source.name.slice(0, 93).trim()} (Copy)`,
        description: source.description,
        color_hex: safeEventColor(source.color_hex),
        start_date: toISODateString(new Date()),
        end_date: null,
        budget: source.budget,
        status: 'active',
      }

      if (useDemoStore.getState().isDemo) {
        const state = useDemoStore.getState()
        const created: FinEvent = {
          ...payload,
          id: `demo-ev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          user_id: 'demo',
          created_at: new Date().toISOString(),
        }
        state.addEvent(created)
        const sourceCats = state.categories.filter((c) => c.event_id === source.id)
        for (const cat of sourceCats) {
          state.addCategory({
            ...cat,
            id: `demo-cat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            event_id: created.id,
            created_at: new Date().toISOString(),
          })
        }
        return created
      }

      if (!userId) throw new Error('You must be signed in')
      const { data: createdData, error: createError } = await supabase
        .from('events')
        .insert({ ...payload, user_id: userId })
        .select()
        .single()
      if (createError) throw createError
      const created = createdData as FinEvent

      const { data: sourceCats, error: catsError } = await supabase
        .from('categories')
        .select('name, main_group, type, color_hex')
        .eq('user_id', userId)
        .eq('event_id', source.id)
      if (catsError) throw catsError

      if (sourceCats && sourceCats.length > 0) {
        const rows = (sourceCats as Array<Pick<Category, 'name' | 'main_group' | 'type' | 'color_hex'>>).map(
          (cat) => ({
            user_id: userId,
            event_id: created.id,
            name: cat.name,
            main_group: cat.main_group,
            type: cat.type,
            color_hex: cat.color_hex,
            is_default: false,
          }),
        )
        const { error: insertCatsError } = await supabase.from('categories').insert(rows)
        if (insertCatsError) throw insertCatsError
      }

      return created
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['events'] })
      qc.invalidateQueries({ queryKey: ['categories'] })
      addToast({ type: 'success', message: 'Event duplicated' })
    },
    onError: (err: Error) => {
      addToast({ type: 'error', message: err.message })
    },
  })
}
