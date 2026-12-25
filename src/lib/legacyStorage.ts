// Settings saved on a device before the app was renamed use this prefix.
const OLD_PREFIX = 'fintrack_'
const NEW_PREFIX = 'pencekeep_'

/** Moves settings saved under the old name to the new one. A value already saved under the new name wins. */
export function moveLegacyKeys(storage: Storage): void {
  const oldKeys: string[] = []
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i)
    if (key?.startsWith(OLD_PREFIX)) oldKeys.push(key)
  }

  for (const oldKey of oldKeys) {
    const value = storage.getItem(oldKey)
    const newKey = NEW_PREFIX + oldKey.slice(OLD_PREFIX.length)
    // Removed first, so a nearly full storage still has room for the copy
    storage.removeItem(oldKey)
    if (value === null || storage.getItem(newKey) !== null) continue
    try {
      storage.setItem(newKey, value)
    } catch {
      storage.setItem(oldKey, value)
    }
  }
}

// Runs on import, because some modules read their settings while loading. Any module that does
// so must import this file first.
try {
  moveLegacyKeys(localStorage)
  moveLegacyKeys(sessionStorage)
} catch {
  // Storage is blocked: there is nothing to move
}
