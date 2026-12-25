// Amounts go out in the user's own Profile → Currency, by the same rules as
// the app's lib/utils.ts formatCurrency.
export function formatMoney(n: number, currency: string | null | undefined): string {
  const cur = currency || 'BDT'
  if (cur === 'BDT') {
    const sign = n < 0 ? '-' : ''
    return `${sign}৳${Math.abs(n).toLocaleString('en-BD', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
  }
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: cur, minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n)
  } catch {
    return `${cur} ${n.toFixed(2)}`
  }
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
