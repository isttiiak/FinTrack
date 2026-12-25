import { useMemo } from 'react'
import { create } from 'zustand'
import { usePersons } from '@/hooks/useLedger'
import { useRecurringRules } from '@/hooks/useRecurring'
import { buildReminders } from '@/lib/reminders'
import { toISODateString, parseDate } from '@/lib/utils'

// The pencekeep_ prefix is what clears it when another account signs in
const LS_SEEN = 'pencekeep_seen_reminders'

function readSeen(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(LS_SEEN) ?? '[]')
    return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []
  } catch {
    return []
  }
}

// Shared, because the bell is mounted in both the top bar and the sidebar
const useSeenStore = create<{ seen: string[]; setSeen: (ids: string[]) => void }>((set) => ({
  seen: readSeen(),
  setSeen: (ids) => {
    localStorage.setItem(LS_SEEN, JSON.stringify(ids))
    set({ seen: ids })
  },
}))

// Worked out from data already on the device, so it needs no server job. It
// only shows while the app is open; email is a separate roadmap item.
export function useReminders() {
  const { data: rules } = useRecurringRules()
  const { data: persons } = usePersons()
  const { seen, setSeen } = useSeenStore()
  const todayISO = toISODateString(new Date())

  const reminders = useMemo(
    () => buildReminders({ today: parseDate(todayISO), rules: rules ?? [], persons: persons ?? [] }),
    [rules, persons, todayISO],
  )

  return {
    reminders,
    unseenCount: reminders.filter((r) => !seen.includes(r.id)).length,
    // Keeps only current ids, so the list can't grow forever
    markSeen: () => setSeen(reminders.map((r) => r.id)),
  }
}
