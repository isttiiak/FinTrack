import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { deleteAccountNow } from './deleteAccount'

function fakeClient(files: Record<string, string[]>, opts: { removeWorks?: boolean } = {}) {
  const { removeWorks = true } = opts
  const steps: string[] = []
  const bucket = {
    list: vi.fn(async (prefix: string, { limit }: { limit: number }) => ({
      data: (files[prefix] ?? []).slice(0, limit).map((name) => ({ name })),
      error: null,
    })),
    remove: vi.fn(async (paths: string[]) => {
      if (!removeWorks) return { data: [], error: null }
      steps.push(`remove ${paths.length}`)
      for (const path of paths) {
        const cut = path.lastIndexOf('/')
        files[path.slice(0, cut)] = files[path.slice(0, cut)].filter((n) => n !== path.slice(cut + 1))
      }
      return { data: paths, error: null }
    }),
  }
  const rpc = vi.fn(async (name: string) => {
    steps.push(name)
    return { error: null }
  })
  return { client: { storage: { from: () => bucket }, rpc } as unknown as SupabaseClient, files, steps, rpc }
}

describe('deleteAccountNow', () => {
  it('removes every receipt, past the first page, before deleting the account', async () => {
    const { client, files, steps } = fakeClient({
      'u1/transactions': Array.from({ length: 130 }, (_, i) => `${i}.jpg`),
      'u1/investments': ['a.pdf'],
    })
    await deleteAccountNow(client, 'u1')
    expect(Object.values(files).flat()).toEqual([])
    expect(steps).toEqual(['remove 100', 'remove 30', 'remove 1', 'delete_my_account_now'])
  })

  it('keeps the account when its files could not be removed', async () => {
    const { client, rpc } = fakeClient({ 'u1/ledger': ['a.jpg'] }, { removeWorks: false })
    await expect(deleteAccountNow(client, 'u1')).rejects.toThrow('Receipt files')
    expect(rpc).not.toHaveBeenCalled()
  })
})
