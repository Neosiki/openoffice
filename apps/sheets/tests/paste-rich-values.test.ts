import { CellValueType } from '@univerjs/core'
import { describe, expect, it } from 'vitest'
import {
  transformCell,
  type SourceCell,
  type PasteSpecialOptions,
} from '../src/renderer/paste-special'
const base: PasteSpecialOptions = {
  type: 'values',
  operation: 'none',
  skipBlanks: false,
  transpose: false,
  link: false,
}
describe('value-only paste from rich-text cells', () => {
  it.each([null, 'stale cached value'])('uses the body instead of scalar %s', (v) => {
    const source = { v, p: { body: { dataStream: 'First\rSecond\r\n' } } } as unknown as SourceCell
    const out = transformCell({ source, target: null, rowDelta: 0, columnDelta: 0 }, base, (f) => f)
    expect(out).toMatchObject({ v: 'First\rSecond', t: CellValueType.STRING, p: null, f: null })
  })
  it('keeps number-format-only paste while flattening the rich text', () => {
    const source = {
      v: null,
      p: { body: { dataStream: '00123\r\n' } },
      s: { n: { pattern: '@' } },
    } as unknown as SourceCell
    expect(
      transformCell(
        { source, target: null, rowDelta: 0, columnDelta: 0 },
        { ...base, type: 'values-numfmt' },
        (f) => f,
      ),
    ).toMatchObject({ v: '00123', t: CellValueType.STRING, p: null, s: { n: { pattern: '@' } } })
  })
  it('retains the rich-text document for a full paste', () => {
    const source = { v: null, p: { body: { dataStream: 'Body\r\n' } } } as unknown as SourceCell
    expect(
      transformCell(
        { source, target: null, rowDelta: 0, columnDelta: 0 },
        { ...base, type: 'all' },
        (f) => f,
      )?.p,
    ).toBe(source?.p)
  })
})
