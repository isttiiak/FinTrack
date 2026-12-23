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

  it('produces a valid SVG path with quiet zone padding', () => {
    const matrix = generateQrMatrix('https://example.com/household?join=abc12345')
    const { path, viewBoxSize } = qrMatrixToSvgPath(matrix, 2)
    expect(viewBoxSize).toBe(matrix.length + 4)
    expect(path.startsWith('M')).toBe(true)
  })
})
