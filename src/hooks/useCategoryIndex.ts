import { useMemo } from 'react'
import { useExpenses } from '@/hooks/useExpenses'
import { buildCategoryIndex } from '@/lib/categorySuggest'
import { toISODateString } from '@/lib/utils'

// Same range as the Expenses page's all-time list, so both share one fetch
export function useCategoryIndex() {
  const { data: history, isLoading } = useExpenses({ from: '2000-01-01', to: toISODateString(new Date()) })
  const index = useMemo(() => buildCategoryIndex(history ?? []), [history])
  return { index, isLoading }
}
