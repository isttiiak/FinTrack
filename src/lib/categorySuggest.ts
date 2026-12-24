import type { Category, Transaction } from '@/types/expense.types'

type HistoryTxn = Pick<Transaction, 'type' | 'category_id' | 'description'>
type SuggestCategory = Pick<Category, 'id' | 'name' | 'type'>

// Category → how many past entries used it
type Tally = Map<string, number>

export interface CategoryIndex {
  phrases: Map<string, Tally>
  words: Map<string, Tally>
}

// Words that say nothing about the category
const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'to', 'at', 'in', 'on', 'of', 'my', 'a', 'an',
  'paid', 'pay', 'payment', 'bill', 'buy', 'bought', 'cost', 'other', 'others', 'misc',
])

const MIN_WORD_ENTRIES = 2
const MIN_SHARE = 0.6

export function descriptionWords(text: string): string[] {
  const words = text.toLowerCase().normalize('NFC').split(/[^\p{L}\p{M}\p{N}]+/u)
  return [...new Set(words.filter((w) => w.length >= 2 && !/^\p{N}+$/u.test(w) && !STOP_WORDS.has(w)))]
}

function phraseKey(type: string, text: string): string {
  return `${type}|${text.toLowerCase().normalize('NFC').trim().replace(/\s+/g, ' ')}`
}

function add(map: Map<string, Tally>, key: string, categoryId: string) {
  let tally = map.get(key)
  if (!tally) map.set(key, (tally = new Map()))
  tally.set(categoryId, (tally.get(categoryId) ?? 0) + 1)
}

export function buildCategoryIndex(history: HistoryTxn[]): CategoryIndex {
  const index: CategoryIndex = { phrases: new Map(), words: new Map() }
  for (const t of history) {
    if (!t.category_id || !t.description?.trim()) continue
    add(index.phrases, phraseKey(t.type, t.description), t.category_id)
    for (const w of descriptionWords(t.description)) add(index.words, `${t.type}|${w}`, t.category_id)
  }
  return index
}

// The clear favourite in a tally, or null when past entries disagree
function favourite(tally: Tally | undefined, allowed: Set<string>, minEntries: number) {
  if (!tally) return null
  let total = 0
  let best: string | null = null
  let bestCount = 0
  for (const [id, count] of tally) {
    total += count
    if (allowed.has(id) && count > bestCount) { best = id; bestCount = count }
  }
  if (!best || total < minEntries || bestCount / total < MIN_SHARE) return null
  return { id: best, share: bestCount / total }
}

// Best guess from the user's own history: the same description first, then the
// words in it, then a category whose name appears in the text. Returns null
// rather than a weak guess.
export function suggestCategory(
  description: string,
  type: 'Expense' | 'Income',
  categories: SuggestCategory[],
  index: CategoryIndex,
): string | null {
  if (description.trim().length < 2) return null
  const usable = categories.filter((c) => c.type === type)
  const allowed = new Set(usable.map((c) => c.id))

  const samePhrase = favourite(index.phrases.get(phraseKey(type, description)), allowed, 1)
  if (samePhrase) return samePhrase.id

  const words = descriptionWords(description)
  const votes = new Map<string, number>()
  for (const w of words) {
    const fav = favourite(index.words.get(`${type}|${w}`), allowed, MIN_WORD_ENTRIES)
    if (fav) votes.set(fav.id, (votes.get(fav.id) ?? 0) + fav.share)
  }
  const ranked = [...votes].sort((a, b) => b[1] - a[1])
  if (ranked.length === 1 || (ranked.length > 1 && ranked[0][1] > ranked[1][1])) return ranked[0][0]
  if (ranked.length > 1) return null

  const inText = new Set(words)
  const named = usable.filter((c) => {
    const nameWords = descriptionWords(c.name)
    return nameWords.length > 0 && nameWords.every((w) => inText.has(w))
  })
  return named.length === 1 ? named[0].id : null
}
