import type { ReactNode } from 'react'
import { GROQ_MODELS } from '@/lib/constants'

export function groqModelLabel(id: string): string {
  return GROQ_MODELS.find((m) => m.id === id)?.label ?? id
}

export function renderInline(text: string): ReactNode {
  const pattern = /(\*\*.+?\*\*|__.+?__|`.+?`|\*[^*\n]+?\*|(?<!\w)_[^_\n]+?_(?!\w))/g
  return text
    .split(pattern)
    .filter(Boolean)
    .map((part, i) => {
      if (/^\*\*.+\*\*$/.test(part) || /^__.+__$/.test(part)) {
        return <strong key={i}>{part.slice(2, -2)}</strong>
      }
      if (/^`.+`$/.test(part)) {
        return (
          <code key={i} className="aih-inline-code">
            {part.slice(1, -1)}
          </code>
        )
      }
      if (/^\*[^*]+\*$/.test(part) || /^_[^_]+_$/.test(part)) {
        return <em key={i}>{part.slice(1, -1)}</em>
      }
      return part
    })
}

function isTableRow(line: string): boolean {
  const t = line.trim()
  return t.startsWith('|') && t.endsWith('|') && t.slice(1, -1).includes('|')
}

function isTableSeparator(line: string): boolean {
  const t = line.trim()
  if (!t.startsWith('|') || !t.endsWith('|')) return false
  const cells = t
    .slice(1, -1)
    .split('|')
    .map((c) => c.trim())
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c))
}

function splitTableCells(line: string): string[] {
  return line
    .trim()
    .slice(1, -1)
    .split('|')
    .map((c) => c.trim())
}

export function formatAIResult(text: string): ReactNode[] {
  const rawLines = text.split('\n')
  const nodes: ReactNode[] = []
  let i = 0
  let keyCounter = 0

  while (i < rawLines.length) {
    const line = rawLines[i]
    const trimmed = line.trim()
    if (!trimmed) {
      i++
      continue
    }

    // Markdown table block: header row + separator row + 0+ body rows
    if (
      isTableRow(trimmed) &&
      i + 1 < rawLines.length &&
      isTableSeparator(rawLines[i + 1])
    ) {
      const headers = splitTableCells(trimmed)
      i += 2
      const rows: string[][] = []
      while (i < rawLines.length && isTableRow(rawLines[i])) {
        rows.push(splitTableCells(rawLines[i]))
        i++
      }
      nodes.push(
        <div key={keyCounter++} className="aih-table-wrap">
          <table className="aih-table">
            <thead>
              <tr>
                {headers.map((h, ci) => (
                  <th key={ci}>{renderInline(h)}</th>
                ))}
              </tr>
            </thead>
            {rows.length > 0 && (
              <tbody>
                {rows.map((row, ri) => (
                  <tr key={ri}>
                    {headers.map((_, ci) => (
                      <td key={ci}>{renderInline(row[ci] ?? '')}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </div>,
      )
      continue
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      nodes.push(<hr key={keyCounter++} className="aih-result-hr" />)
      i++
      continue
    }

    // Whole-line bold section heading (non-greedy single bold span only)
    const wholeLineBold = /^\*\*([^*]+)\*\*$/.test(trimmed) && trimmed.length < 80
    const numberedMatch = trimmed.match(/^(\d+\.)\s+(.*)$/)
    const isUnorderedBullet =
      !wholeLineBold &&
      !/^\*\*/.test(trimmed) &&
      (/^[•-]\s+/.test(trimmed) || /^\*\s+/.test(trimmed))
    const isBullet = isUnorderedBullet || Boolean(numberedMatch)

    const leadingSpaces = line.length - line.trimStart().length
    const isIndented = leadingSpaces >= 2

    const isHeader =
      !isBullet &&
      (wholeLineBold ||
        /^#{1,3}\s/.test(trimmed) ||
        (trimmed.endsWith(':') && trimmed.length < 60 && !isIndented))

    if (isHeader) {
      const clean = wholeLineBold
        ? trimmed.slice(2, -2)
        : trimmed.replace(/^#+\s*/, '')
      nodes.push(
        <p key={keyCounter++} className="aih-result-heading">
          {renderInline(clean)}
        </p>,
      )
      i++
      continue
    }

    if (numberedMatch) {
      nodes.push(
        <div
          key={keyCounter++}
          className={`aih-result-bullet${isIndented ? ' aih-result-bullet-nested' : ''}`}
        >
          <span className="aih-result-bullet-num">{numberedMatch[1]}</span>
          <span className="aih-result-bullet-text">{renderInline(numberedMatch[2])}</span>
        </div>,
      )
      i++
      continue
    }

    if (isUnorderedBullet) {
      const clean = trimmed.replace(/^[•*-]\s+/, '')
      nodes.push(
        <div
          key={keyCounter++}
          className={`aih-result-bullet${isIndented ? ' aih-result-bullet-nested' : ''}`}
        >
          <span className="aih-result-bullet-dot">•</span>
          <span className="aih-result-bullet-text">{renderInline(clean)}</span>
        </div>,
      )
      i++
      continue
    }

    nodes.push(
      <p key={keyCounter++} className="aih-result-p">
        {renderInline(trimmed)}
      </p>,
    )
    i++
  }

  return nodes
}
