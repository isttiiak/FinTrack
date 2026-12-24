import { describe, expect, it } from 'vitest'
import { generateQrMatrix, qrMatrixToSvgPath } from './qrSvg'

describe('qrSvg', () => {
  it('generates a deterministic square QR matrix with 7x7 finder patterns', () => {
    const url = 'https://pencekeep.bustandeen.com/household?join=flat-4b-london'
    const matrix = generateQrMatrix(url)
    const size = matrix.length

    expect(size).toBeGreaterThanOrEqual(21)
    expect(matrix.every((row) => row.length === size)).toBe(true)
    expect(generateQrMatrix(url)).toEqual(matrix)

    // Top-left finder pattern center (3,3) is dark and inner ring (1,1) is light
    expect(matrix[0][0]).toBe(true)
    expect(matrix[1][1]).toBe(false)
    expect(matrix[3][3]).toBe(true)

    // Top-right & bottom-left finder centers
    expect(matrix[3][size - 4]).toBe(true)
    expect(matrix[size - 4][3]).toBe(true)
  })

  // A scanner reads these 15 bits first. If they are wrong nothing decodes,
  // however good the rest looks. Values are the level M rows of the table in
  // ISO/IEC 18004 Annex C, indexed by mask.
  it('writes both copies of the format information where scanners look', () => {
    const LEVEL_M = [
      '101010000010010', '101000100100101', '101111001111100', '101101101001011',
      '100010111111001', '100000011001110', '100111110010111', '100101010100000',
    ]
    for (const code of ['flat-4b-london', 'a1b2c3d4e5', 'abcdef', 'coxs-trip-2026']) {
      const m = generateQrMatrix(`https://pencekeep.bustandeen.com/household?join=${code}`)
      const n = m.length
      const bit = (r: number, c: number) => (m[r][c] ? '1' : '0')
      const first = [
        ...[0, 1, 2, 3, 4, 5, 7, 8].map((c) => bit(8, c)),
        ...[7, 5, 4, 3, 2, 1, 0].map((r) => bit(r, 8)),
      ].join('')
      const second = [
        ...[1, 2, 3, 4, 5, 6, 7].map((k) => bit(n - k, 8)),
        ...[8, 7, 6, 5, 4, 3, 2, 1].map((k) => bit(8, n - k)),
      ].join('')
      expect(LEVEL_M).toContain(first)
      expect(second).toBe(first)
      expect(m[n - 8][8]).toBe(true) // the always-dark module
    }
  })

  it('produces a valid SVG path with quiet zone padding', () => {
    const matrix = generateQrMatrix('https://example.com/household?join=abc12345')
    const { path, viewBoxSize } = qrMatrixToSvgPath(matrix)
    expect(viewBoxSize).toBe(matrix.length + 8)
    expect(path.startsWith('M')).toBe(true)
  })
})
