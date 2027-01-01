import { expect, it } from 'vitest'
import { absoluteListSource, stopsByDefault } from '../src/renderer/data-validation-defaults'

it.each(['=$A$0', '=$A$1:$A$1048577', "='List 1'!$XFE$1:$A$1", '=$XFE:$A'])(
  'leaves %s unjudged',
  (source) => {
    expect(absoluteListSource(source)).toBeNull()
    expect(stopsByDefault('list', undefined, [source])).toBe(false)
  },
)
it('allows the final cell and an unbounded last column', () => {
  expect(absoluteListSource('=$XFD$1048576')).toMatchObject({
    startRow: 1048575,
    startColumn: 16383,
  })
  expect(absoluteListSource('=$XFD:$XFD')).toMatchObject({ endRow: Infinity, endColumn: 16383 })
})
