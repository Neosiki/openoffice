import { expect, it } from 'vitest'
import { CellValueType } from '@univerjs/core'
import { clipboardField, plainTextFromCells } from '../src/renderer/clipboard-tsv'
it.each(['FALSE', 'false', false, 0, '0'])('copies boolean %s as FALSE', (v) => {
  expect(clipboardField({ t: CellValueType.BOOLEAN, v })).toBe('FALSE')
})
it('keeps text, true, empty and false cells distinct in a copied row', () => {
  const row = [
    { t: CellValueType.STRING, v: 'false' },
    { t: CellValueType.BOOLEAN, v: 'TRUE' },
    { t: CellValueType.BOOLEAN, v: '' },
    { t: CellValueType.BOOLEAN, v: 'FALSE' },
  ]
  expect(plainTextFromCells([0], [0, 1, 2, 3], (_, col) => row[col])).toBe('false\tTRUE\t\tFALSE')
})
