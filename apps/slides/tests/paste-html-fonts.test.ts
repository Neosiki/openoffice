// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { readPastedHtml } from '../src/renderer/paste-html'

function fontOf(family: string): string | undefined {
  const html = `<html><body><table><tr><td><span style='font-family: ${family}'>가</span></td><td>나</td></tr></table></body></html>`
  return readPastedHtml(html)!.tables[0]!.cells[0]![0]!.paragraphs[0]!.runs[0]!.fontFamily
}

describe('the font of a pasted table', () => {
  it('is the first real one of the list', () => {
    expect(fontOf('-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif')).toBe('Segoe UI')
    expect(fontOf('system-ui, Pretendard')).toBe('Pretendard')
    expect(fontOf('"맑은 고딕", sans-serif')).toBe('맑은 고딕')
  })

  it('is left to the deck when the list names none', () => {
    expect(fontOf('sans-serif')).toBeUndefined()
    expect(fontOf('var(--body, sans-serif)')).toBeUndefined()
    expect(fontOf('system-ui, sans-serif')).toBeUndefined()
  })
})
