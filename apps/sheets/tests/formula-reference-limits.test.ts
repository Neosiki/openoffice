import { expect, it } from 'vitest'
import { parseFormula } from '../src/renderer/formula-parse'
it.each(['XFE1', 'A1048577'])('lets the name reader resolve %s beyond the last cell', (name) => {
  expect(parseFormula('=' + name)).toEqual({ kind: 'name', name: name.toLowerCase() })
})
it.each(['=A1:XFE2', '=XFE:XFD', '=1048577:1', "='Data'!A1048577", '=$XFE$1'])(
  'defers the invalid reference %s',
  (text) => {
    expect(parseFormula(text)).toBeNull()
  },
)
it('accepts the final legal cell', () => {
  expect(parseFormula('=$XFD$1048576')).toMatchObject({
    kind: 'range',
    endColumn: 16383,
    endRow: 1048575,
  })
})
