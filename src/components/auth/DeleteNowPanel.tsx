import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { deleteAccountNow } from '@/lib/deleteAccount'
import { useUIStore } from '@/stores/uiStore'

// Shown on the "scheduled for deletion" screen, for people who don't want to
// wait out the 30-day recovery window.
export default function DeleteNowPanel({ userId, disabled }: { userId: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const addToast = useUIStore((s) => s.addToast)
  const qc = useQueryClient()

  async function handleDelete(e: React.FormEvent) {
    e.preventDefault()
    if (text !== 'DELETE' || deleting) return
    setDeleting(true)
    setError(null)
    try {
      await deleteAccountNow(supabase, userId)
    } catch {
      setError('Could not finish deleting your account. Please try again.')
      setDeleting(false)
      return
    }
    qc.clear()
    addToast({ type: 'success', message: 'Your account and data were permanently deleted.' })
    // Local only: the server no longer knows this account.
    await supabase.auth.signOut({ scope: 'local' })
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={disabled}
        style={{ background: 'none', border: 'none', padding: 8, fontSize: 13, color: 'var(--text-secondary)', textDecoration: 'underline', cursor: 'pointer' }}
      >
        Delete permanently now
      </button>
    )
  }

  return (
    <form onSubmit={handleDelete} style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 10, textAlign: 'left' }}>
      <label htmlFor="delete-now" style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
        This removes your account, records and receipts right away. It can&apos;t be undone. Type <strong style={{ color: 'var(--text-primary)' }}>DELETE</strong> to confirm.
      </label>
      <input
        id="delete-now"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Type DELETE"
        autoComplete="off"
        autoFocus
        style={{ padding: '10px 12px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: 16 }}
      />
      {error && <p role="alert" style={{ fontSize: 12, color: '#FCA5A5', margin: 0 }}>{error}</p>}
      <button
        type="submit"
        disabled={text !== 'DELETE' || deleting}
        style={{ padding: '11px 16px', borderRadius: 10, border: '1px solid var(--accent-red)', background: 'transparent', color: 'var(--text-primary)', fontWeight: 600, fontSize: 14, cursor: text === 'DELETE' && !deleting ? 'pointer' : 'not-allowed', opacity: text === 'DELETE' ? 1 : 0.45 }}
      >
        {deleting ? 'Deleting…' : 'Delete everything now'}
      </button>
    </form>
  )
}
