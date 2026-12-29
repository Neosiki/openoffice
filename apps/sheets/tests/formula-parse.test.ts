import { describe, expect, it } from 'vitest'

import { nodesOf, parseFormula, type FormulaNode } from '../src/renderer/formula-parse'

/** The tree with brackets around everything that has parts. */
function shown(node: FormulaNode | null): string {
  if (!node) return ''
  switch (node.kind) {
    case 'value':
      return typeof node.value === 'object' && node.value
        ? node.value.code
        : JSON.stringify(node.value)
    case 'name':
      return node.name
    case 'negate':
      return `(-${shown(node.of)})`
    case 'plus':
      return shown(node.of)
    case 'percent':
      return `(${shown(node.of)}%)`
    case 'group':
      return shown(node.of)
    case 'binary':
      return `(${shown(node.left)}${node.operator}${shown(node.right)})`
    case 'call':
      return `${node.name}(${node.args.map(shown).join(',')})`
    case 'array':
      return `${node.height}x${node.width}${JSON.stringify(node.cells)}`
    case 'range': {
      const { sheet, startRow, endRow, startColumn, endColumn, startMoves, endMoves } = node
      const end = (row: number | null, column: number | null, moves: boolean): string =>
        `${column ?? '*'}/${row ?? '*'}${row !== null && !moves ? '!' : ''}`
      const [first, last] = [
        end(startRow, startColumn, startMoves),
        end(endRow, endColumn, endMoves),
      ]
      return `${sheet === null ? '' : `${sheet}:`}[${first === last ? first : `${first} ${last}`}]`
    }
  }
}
const read = (text: string): string | null => {
  const node = parseFormula(text)
  return node && shown(node)
}

describe('parseFormula', () => {
  it.each([
    ['=1+2*3^2', '(1+(2*(3^2)))'],
    ['=2^3^2', '((2^3)^2)'],
    ['=-2^2', '((-2)^2)'],
    ['=5%*200', '((5%)*200)'],
    ['=1-2-3', '((1-2)-3)'],
    ['="a"&1+2="a3"', '(("a"&(1+2))="a3")'],
    ['=1<>2', '(1<>2)'],
    ['= ( 1 + 2 ) * 3 ', '((1+2)*3)'],
    ['="say ""hi"""', '"say \\"hi\\""'],
    ['=1.5E3+.5', '(1500+0.5)'],
    ['=TRUE', 'true'],
    ['=if(a1,,1)', 'IF([0/0],,1)'],
    ['=_xlfn.XLOOKUP(1,A:A,B:B)', 'XLOOKUP(1,[0/*],[1/*])'],
    ['=SUM($A$1:B2)', 'SUM([0/0! 1/1])'],
    ['=SUM(B2:A$1)', 'SUM([0/0! 1/1])'],
    ['=SUM(2:3)', 'SUM([*/1 */2])'],
    ["='3월 자료'!C5", '3월 자료:[2/4]'],
    ["='it''s'!A1", "it's:[0/0]"],
    ['=자료!A1', '자료:[0/0]'],
    ['=Sheet1!#REF!+1', '(#REF!+1)'],
    ['=단가*2', '(단가*2)'],
    ['=#N/A', '#N/A'],
    ['={1}', '1x1{"0":{"0":{"v":1,"t":2}}}'],
    ['={-1.5,"a""b"}', '1x2{"0":{"0":{"v":-1.5,"t":2},"1":{"v":"a\\"b","t":1}}}'],
    ['={ true ; #n/a }', '2x1{"0":{"0":{"v":1,"t":3}},"1":{"0":{"v":"#N/A","t":1}}}'],
  ])('reads %s', (text, tree) => {
    expect(read(text)).toBe(tree)
  })

  it('reads 15 digits of a number, as Excel does', () => {
    expect(read('=1234567890123456789')).toBe('1234567890123450000')
    expect(read('=0.1234567890123456')).toBe('0.123456789012345')
  })

  it.each([
    '=Table1[Sales]',
    '=[Book2.xlsx]Sheet1!A1',
    '={1,2;3}',
    '={1,A1}',
    '={1,{2}}',
    '={}',
    '={1,2',
    '=A1#',
    '=@A1:A3',
    '=1+',
    '=(1',
    '=SUM(1',
    '=A1 B1',
    '="open',
    '',
  ])('leaves %s to others', (text) => {
    expect(read(text)).toBeNull()
  })

  it('does not run out of stack', () => {
    expect(parseFormula(`=${'('.repeat(5000)}1${')'.repeat(5000)}`)).toBeNull()
    expect(parseFormula(`=${'-'.repeat(50_000)}1`)).toBeNull()
    expect(parseFormula(`=1${'+1'.repeat(2000)}`)).not.toBeNull()
  })

  it('gives all the parts of a tree', () => {
    const kinds = [...nodesOf(parseFormula('=IF(A1>1,-x,SUM(B:B)%)')!)].map(({ kind }) => kind)
    expect(kinds.filter((kind) => kind === 'range')).toHaveLength(2)
    expect(kinds).toEqual(expect.arrayContaining(['call', 'binary', 'negate', 'name', 'percent']))
  })
})
