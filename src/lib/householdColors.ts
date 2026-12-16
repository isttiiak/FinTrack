export interface ColorOption {
  hex: string
  label: string
}

export const DEFAULT_HOUSEHOLD_COLOR = '#4FA981'

export const HOUSEHOLD_ACCENT_COLORS: ColorOption[] = [
  { hex: '#4FA981', label: 'Emerald' },
  { hex: '#0284C7', label: 'Ocean' },
  { hex: '#7C3AED', label: 'Violet' },
  { hex: '#D97706', label: 'Amber' },
  { hex: '#DB2777', label: 'Rose' },
  { hex: '#0D9488', label: 'Teal' },
  { hex: '#4F46E5', label: 'Indigo' },
  { hex: '#EA580C', label: 'Terracotta' },
]

export const MEMBER_COLORS: ColorOption[] = [
  { hex: '#4FA981', label: 'Emerald' },
  { hex: '#3B82F6', label: 'Blue' },
  { hex: '#F59E0B', label: 'Gold' },
  { hex: '#EC4899', label: 'Pink' },
  { hex: '#8B5CF6', label: 'Purple' },
  { hex: '#06B6D4', label: 'Cyan' },
  { hex: '#F97316', label: 'Orange' },
  { hex: '#10B981', label: 'Mint' },
  { hex: '#6366F1', label: 'Indigo' },
  { hex: '#EF4444', label: 'Coral' },
]

/**
 * Picks the first unused member color from MEMBER_COLORS, falling back
 * deterministically around the palette once all colors are taken.
 */
export function pickNextMemberColor(usedColors: ReadonlyArray<string | null | undefined>): string {
  const used = new Set(
    usedColors
      .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
      .map((c) => c.trim().toUpperCase()),
  )
  for (const option of MEMBER_COLORS) {
    if (!used.has(option.hex.toUpperCase())) return option.hex
  }
  return MEMBER_COLORS[usedColors.length % MEMBER_COLORS.length].hex
}
