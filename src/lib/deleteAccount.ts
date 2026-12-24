import type { SupabaseClient } from '@supabase/supabase-js'
import { RECEIPT_BUCKET, type ReceiptEntity } from '@/lib/receipts'

const RECEIPT_FOLDERS: ReceiptEntity[] = ['transactions', 'ledger', 'investments']
const PAGE = 100

async function removeReceiptFiles(client: SupabaseClient, userId: string): Promise<void> {
  const bucket = client.storage.from(RECEIPT_BUCKET)
  for (const folder of RECEIPT_FOLDERS) {
    const prefix = `${userId}/${folder}`
    // Always read the first page: each round removes what it listed.
    for (;;) {
      const { data, error } = await bucket.list(prefix, { limit: PAGE })
      if (error) throw error
      if (!data?.length) break
      const { data: removed, error: removeError } = await bucket.remove(data.map((f) => `${prefix}/${f.name}`))
      if (removeError) throw removeError
      if (!removed?.length) throw new Error('Receipt files could not be removed')
    }
  }
}

// Deletes an account that is already scheduled for deletion, without waiting
// for the 30 days. Files go first: the database can't remove them, and once
// the account is gone nobody has permission to.
export async function deleteAccountNow(client: SupabaseClient, userId: string): Promise<void> {
  await removeReceiptFiles(client, userId)
  const { error } = await client.rpc('delete_my_account_now')
  if (error) throw error
}
