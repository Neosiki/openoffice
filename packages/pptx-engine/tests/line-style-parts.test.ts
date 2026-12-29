/**
 * An outline states some of a line and leaves the rest to the style of its shape. What becomes
 * of each part was read from PowerPoint for Windows 16.0 (Shape.Line), for a shape and for a
 * connector, with every reference to the three lines of this theme.
 */
import { describe, expect, it } from 'vitest'
import { parseSlide } from '../src/parse'
import { parseTheme } from '../src/theme'
import type { TextElement } from '../src/types'

const COLOR = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'
const RED = '<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>'
const theme = parseTheme(
  '<a:theme xmlns:a="a"><a:themeElements><a:clrScheme name="c">' +
    '<a:dk1><a:srgbClr val="000000"/></a:dk1><a:accent1><a:srgbClr val="4F81BD"/></a:accent1>' +
    `</a:clrScheme><a:fmtScheme name="f"><a:lnStyleLst><a:ln w="9525">${COLOR}</a:ln>` +
    `<a:ln w="25400" cap="rnd" cmpd="dbl">${COLOR}<a:prstDash val="sysDash"/><a:round/></a:ln>` +
    `<a:ln w="38100">${COLOR}<a:prstDash val="solid"/><a:tailEnd type="oval"/></a:ln>` +
    '</a:lnStyleLst></a:fmtScheme></a:themeElements></a:theme>',
)

function line(kind: 'sp' | 'cxnSp', ref: number | null, ln: string): string {
  const nv = `<p:nv${kind === 'sp' ? 'Sp' : 'CxnSp'}Pr/>`
  const style =
    ref === null
      ? ''
      : `<p:style><a:lnRef idx="${ref}"><a:schemeClr val="accent1"/></a:lnRef></p:style>`
  const sp = `<p:${kind}>${nv}<p:spPr><a:prstGeom prst="line"/>${ln}</p:spPr>${style}</p:${kind}>`
  const slideXml =
    '<p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree><p:nvGrpSpPr/><p:grpSpPr/>' +
    `${sp}</p:spTree></p:cSld></p:sld>`
  const { stroke } = parseSlide({ path: 's.xml', slideXml, ctx: { theme } })
    .elements[0] as TextElement
  if (!stroke) return 'none'
  const { fill, width, dash, compound, headEnd, tailEnd } = stroke
  return [
    width / 12700,
    { '#FF0000': 'red', '#4F81BD': 'blue', '#000000': 'black' }[
      fill.type === 'solid' ? fill.color : ''
    ],
    dash && dash !== 'solid' ? dash : '',
    compound ?? '',
    headEnd || tailEnd ? `${headEnd?.type ?? ''}>${tailEnd?.type ?? ''}` : '',
  ]
    .filter((part) => part !== '')
    .join(' ')
}

/** a:ln, then what is drawn with a reference to the first, second and third line of the theme */
const DRAWN: ReadonlyArray<readonly [ln: string, ...drawn: string[]]> = [
  ['', '0.75 blue', '2 blue sysDash dbl', '3 blue >oval'],
  ['<a:ln/>', '0.75 blue', '2 blue sysDash dbl', '3 blue >oval'],
  [`<a:ln>${RED}</a:ln>`, '0.75 red', '2 red sysDash dbl', '3 red >oval'],
  ['<a:ln w="50800"/>', '4 blue', '4 blue sysDash dbl', '4 blue >oval'],
  [
    '<a:ln><a:prstDash val="dash"/></a:ln>',
    '0.75 blue dash',
    '2 blue dash dbl',
    '3 blue dash >oval',
  ],
  ['<a:ln><a:prstDash val="solid"/></a:ln>', '0.75 blue', '2 blue dbl', '3 blue >oval'],
  [
    '<a:ln><a:headEnd type="triangle"/></a:ln>',
    '0.75 blue triangle>',
    '2 blue sysDash dbl triangle>',
    '3 blue triangle>oval',
  ],
  ['<a:ln><a:tailEnd type="none"/></a:ln>', '0.75 blue', '2 blue sysDash dbl', '3 blue'],
  ['<a:ln cmpd="sng"/>', '0.75 blue', '2 blue sysDash', '3 blue >oval'],
  [`<a:ln w="50800">${RED}</a:ln>`, '4 red', '4 red sysDash dbl', '4 red >oval'],
  ['<a:ln><a:noFill/></a:ln>', 'none', 'none', 'none'],
  [`<a:ln w="0">${RED}</a:ln>`, '0 red', '0 red sysDash dbl', '0 red >oval'],
]

describe('a line takes each part it does not state from the style of its shape', () => {
  it.each(DRAWN)('%s', (ln, ...drawn) => {
    for (const kind of ['sp', 'cxnSp'] as const)
      expect([1, 2, 3].map((ref) => line(kind, ref, ln))).toEqual(drawn)
  })

  it('with no style it is three quarters of a point wide', () => {
    for (const kind of ['sp', 'cxnSp'] as const)
      for (const ref of [null, 0]) {
        expect(line(kind, ref, `<a:ln>${RED}</a:ln>`)).toBe('0.75 red')
        expect(line(kind, ref, '<a:ln><a:noFill/></a:ln>')).toBe('none')
      }
  })

  it('without a colour it is not there, but a connector is still shown', () => {
    for (const ln of ['', '<a:ln/>', '<a:ln w="50800"/>']) {
      expect(line('sp', null, ln)).toBe('none')
      expect(line('sp', 0, ln)).toBe('none')
    }
    // PowerPoint draws nothing; nothing could be picked or deleted here then
    expect(line('cxnSp', null, '<a:ln w="50800"/>')).toBe('4 black')
  })
})
