import { expect, it } from 'vitest'
import { generateWithCapturedMatrix } from '../src/renderer/clipboard-tsv'
it.each([true, false])('restores instance readers after a copy (throws: %s)', (fail) => {
  const sheet = { getMatrixWithMergedCells: () => ({ getValue: () => null }) }
  const prior = Object.getOwnPropertyDescriptor(sheet, 'getMatrixWithMergedCells')
  const copy = () =>
    generateWithCapturedMatrix(
      sheet,
      () => {
        if (fail) throw new Error('interrupted')
        return 'ok'
      },
      () => null,
    )
  if (fail) expect(copy).toThrow('interrupted')
  else expect(copy().result).toBe('ok')
  expect(Object.getOwnPropertyDescriptor(sheet, 'getMatrixWithMergedCells')).toEqual(prior)
})
