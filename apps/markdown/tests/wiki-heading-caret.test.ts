import { expect, it } from 'vitest'
import { parseWikiHeads } from '../src/main/wiki-heads'

it.each(['x^2', 'A^beta', '속도^2'])('retains %s as a complete heading', (text) => {
  expect(parseWikiHeads('# ' + text)).toEqual([{ kind: 'heading', text, level: 1 }])
})

it('removes only the separate block id after an exponent', () => {
  expect(parseWikiHeads('## x^2 ^part-1')).toEqual([
    { kind: 'heading', text: 'x^2', level: 2 },
    { kind: 'block', id: 'part-1', text: '## x^2' },
  ])
})
