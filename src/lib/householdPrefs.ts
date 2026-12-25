const LS_HH_PAYMENT_METHODS = 'pencekeep_hh_payment_methods'

function readMap(): Record<string, string> {
  if (typeof localStorage === 'undefined') return {}
  try {
    const parsed = JSON.parse(localStorage.getItem(LS_HH_PAYMENT_METHODS) ?? '{}')
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {}
  } catch {
    return {}
  }
}

export function getLastHouseholdPaymentMethod(householdId: string): string | null {
  if (!householdId) return null
  const val = readMap()[householdId]
  return typeof val === 'string' && val.trim().length > 0 ? val : null
}

export function setLastHouseholdPaymentMethod(householdId: string, method: string | null): void {
  if (!householdId || typeof localStorage === 'undefined') return
  try {
    const map = readMap()
    if (method && method.trim().length > 0) {
      map[householdId] = method.trim()
    } else {
      delete map[householdId]
    }
    localStorage.setItem(LS_HH_PAYMENT_METHODS, JSON.stringify(map))
  } catch {
    // Ignore storage failures in private browsing mode
  }
}
