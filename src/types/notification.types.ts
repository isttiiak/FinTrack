export interface AppNotification {
  id: string
  user_id: string
  household_id: string | null
  type: string
  title: string
  body: string
  entity_type: string | null
  entity_id: string | null
  action_url: string | null
  is_actionable: boolean
  read_at: string | null
  resolved_at: string | null
  created_at: string
}
