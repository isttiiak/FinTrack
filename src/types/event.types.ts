export type EventStatus = 'active' | 'completed'

export interface FinEvent {
  id: string
  user_id: string
  name: string
  description: string | null
  color_hex: string
  start_date: string
  end_date: string | null
  budget: number | null
  status: EventStatus
  created_at: string
}

export type FinEventInput = Omit<FinEvent, 'id' | 'user_id' | 'created_at'>
