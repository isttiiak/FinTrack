// Auto-generated from Supabase — run `supabase gen types typescript` to regenerate.
// This is a placeholder until the Supabase project is created.

export interface UserProfile {
  id: string
  email: string
  full_name: string | null
  avatar_url: string | null
  currency: string
  timezone: string
  created_at: string
  deleted_at: string | null
  notify_budget_alerts: boolean
  notify_weekly_digest: boolean
  notify_monthly_digest: boolean
  // 039; absent on databases that haven't run it
  notify_year_end?: boolean
  email_hide_amounts?: boolean
  transaction_mode: 'expenses_only' | 'both'
  // What the total balance counts besides everyday and household money (034);
  // absent on databases that haven't run it
  balance_include_ledger?: boolean
  balance_include_investments?: boolean
  // null = new account not yet onboarded (016_onboarding_region.sql); absent
  // on databases that haven't run 016, which the app treats as onboarded
  onboarded_at?: string | null
}
