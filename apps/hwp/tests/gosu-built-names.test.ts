import { describe, expect, it } from 'vitest'
import { builtDocumentName } from '../src/shared/gosu-build'

describe('builtDocumentName', () => {
  it('takes the extension off a name with blanks around it', () => {
    expect(builtDocumentName('보고서.hwpx ', 'x')).toBe('보고서.hwpx')
    expect(builtDocumentName(' 보고서.hwp\n', 'x')).toBe('보고서.hwpx')
  })

  it('does not end a cut name in half an emoji or in a dot', () => {
    expect(builtDocumentName(`${'가'.repeat(79)}😀 끝`, 'x')).toBe(`${'가'.repeat(79)}.hwpx`)
    expect(builtDocumentName(`${'가'.repeat(79)}. 다음`, 'x')).toBe(`${'가'.repeat(79)}.hwpx`)
  })

  it('does not take the name of a Windows device', () => {
    expect(builtDocumentName('CON', 'x')).toBe('_CON.hwpx')
    expect(builtDocumentName('nul.txt', 'x')).toBe('_nul.txt.hwpx')
    expect(builtDocumentName('Contents', 'x')).toBe('Contents.hwpx')
  })
})
