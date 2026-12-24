import { useMemo, useState } from 'react'
import { useAICategorySuggest } from '@/hooks/useAICategorySuggest'
import { useCategoryIndex } from '@/hooks/useCategoryIndex'
import { suggestCategory } from '@/lib/categorySuggest'
import type { Category } from '@/types/expense.types'

// The user's own past entries answer first; Groq is only asked when they
// can't, which also keeps its small daily allowance for the other AI features.
export function useCategorySuggest(
  description: string,
  type: 'Expense' | 'Income',
  categories: Category[],
  currentCategoryId: string,
) {
  const { index, isLoading } = useCategoryIndex()
  const [dismissedFor, setDismissedFor] = useState<string | null>(null)
  const dismissed = dismissedFor === description

  const localId = useMemo(
    () => (currentCategoryId ? null : suggestCategory(description, type, categories, index)),
    [description, type, categories, index, currentCategoryId],
  )
  const local = categories.find((c) => c.id === localId) ?? null

  const askAI = !isLoading && !local && !dismissed
  const ai = useAICategorySuggest(askAI ? description : '', categories, currentCategoryId)

  return {
    suggestedCategory: dismissed ? null : (local ?? ai.suggestedCategory),
    source: local ? ('history' as const) : ('ai' as const),
    loading: ai.loading,
    dismiss: () => {
      setDismissedFor(description)
      ai.dismiss()
    },
  }
}
