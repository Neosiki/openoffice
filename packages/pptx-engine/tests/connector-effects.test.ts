/** A connector casts the shadow and has the glow any other shape would: its own, or its style's. */
import { describe, expect, it } from 'vitest'
import { parseSlide } from '../src/parse'
import { parseTheme } from '../src/theme'
import type { TextElement } from '../src/types'

const shadow = (blur: number, color: string) =>
  `<a:outerShdw blurRad="${blur}" dist="20000" dir="5400000">${color}</a:outerShdw>`
const PH = '<a:schemeClr val="phClr"/>'
const theme = parseTheme(
  '<a:theme xmlns:a="a"><a:themeElements><a:clrScheme name="c">' +
    '<a:accent1><a:srgbClr val="4F81BD"/></a:accent1></a:clrScheme><a:fmtScheme name="f">' +
    '<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle>' +
    `<a:effectStyle><a:effectLst>${shadow(40000, PH)}</a:effectLst></a:effectStyle>` +
    `<a:effectStyle><a:effectLst><a:glow rad="60000">${PH}</a:glow></a:effectLst></a:effectStyle>` +
    '</a:effectStyleLst></a:fmtScheme></a:themeElements></a:theme>',
)

function effects(kind: 'sp' | 'cxnSp', ref: number, own = '') {
  const nv = `<p:nv${kind === 'sp' ? 'Sp' : 'CxnSp'}Pr/>`
  const style = `<p:style><a:effectRef idx="${ref}"><a:schemeClr val="accent1"/></a:effectRef></p:style>`
  const sp = `<p:${kind}>${nv}<p:spPr><a:prstGeom prst="line"/>${own}</p:spPr>${style}</p:${kind}>`
  const slideXml =
    '<p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree><p:nvGrpSpPr/><p:grpSpPr/>' +
    `${sp}</p:spTree></p:cSld></p:sld>`
  const el = parseSlide({ path: 's.xml', slideXml, ctx: { theme } }).elements[0] as TextElement
  return { shadow: el.shadow, glow: el.glow }
}

describe('the effects of a connector', () => {
  const none = { shadow: undefined, glow: undefined }

  it('come from the effect style it refers to', () => {
    expect(effects('cxnSp', 0)).toEqual(none)
    expect(effects('cxnSp', 1)).toEqual(none)
    const styled = { color: '#4F81BD', blurRad: 40000, dist: 20000, dirDeg: 90 }
    expect(effects('cxnSp', 2)).toEqual({ shadow: styled, glow: undefined })
    expect(effects('cxnSp', 3)).toEqual({
      shadow: undefined,
      glow: { color: '#4F81BD', radius: 60000 },
    })
  })

  it('are its own once it has a list of them, even an empty one', () => {
    const red = shadow(10000, '<a:srgbClr val="FF0000"/>')
    const own = effects('cxnSp', 2, `<a:effectLst>${red}</a:effectLst>`)
    expect(own.shadow).toMatchObject({ color: '#FF0000', blurRad: 10000 })
    expect(effects('cxnSp', 2, '<a:effectLst/>')).toEqual(none)
  })

  it('are read as those of a shape', () => {
    for (const ref of [0, 1, 2, 3]) expect(effects('cxnSp', ref)).toEqual(effects('sp', ref))
  })
})
