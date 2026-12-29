import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { createBlankPptx, openPptx, type TextElement, type TextRun } from '../src/index'

// What Hangul and Latin text draw with, as PowerPoint for Windows set it (told by the width of
// the letters): a slot no run, paragraph, list or deck default names takes the theme's minor
// font, and the theme names one for Korean text in its Hang entry before its <a:ea>.

const theme = (ea: string, hang: string): string =>
  `<a:latin typeface="Consolas"/><a:ea typeface="${ea}"/><a:cs typeface=""/>` +
  (hang ? `<a:font script="Hang" typeface="${hang}"/>` : '')

/** The faces of 안녕 Hello in a text box, under a theme and without any default text style. */
async function drawn(fonts: string, rPr: string, defaults = ''): Promise<Partial<TextRun>> {
  const zip = await JSZip.loadAsync(await createBlankPptx())
  const edit = async (path: string, change: (xml: string) => string) =>
    zip.file(path, change(await zip.file(path)!.async('string')))
  await edit('ppt/theme/theme1.xml', (xml) =>
    xml.replace(/<a:(m[a-z]+Font)>[\s\S]*?<\/a:\1>/g, `<a:$1>${fonts}</a:$1>`),
  )
  await edit('ppt/presentation.xml', (xml) =>
    xml.replace('</p:presentation>', `${defaults}</p:presentation>`),
  )
  await edit('ppt/slides/slide1.xml', (xml) =>
    xml.replace(
      '</p:spTree>',
      `<p:sp><p:nvSpPr><p:cNvPr id="9" name="box"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="4000000" cy="900000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r>${rPr}<a:t>안녕 Hello</a:t></a:r></a:p></p:txBody></p:sp></p:spTree>`,
    ),
  )
  const opened = await openPptx(await zip.generateAsync({ type: 'uint8array' }))
  const box = opened.deck.slides[0]!.elements.find((e) => e.name === 'box') as TextElement
  const { fontFamily, latinFamily } = box.text!.paragraphs[0]!.runs[0]!
  return { fontFamily, latinFamily }
}

const LATIN_ONLY = '<a:latin typeface="Georgia"/>'
const tagged = (faces = ''): string => `<a:rPr lang="ko-KR" altLang="en-US">${faces}</a:rPr>`
const untagged = (faces = ''): string => `<a:rPr sz="2000">${faces}</a:rPr>`

describe('text that names no face', () => {
  it.each([
    ['Korean text, Hang entry', theme('나눔고딕', 'KoPub돋움체'), tagged(), 'KoPub돋움체'],
    ['Korean text, no Hang entry', theme('나눔고딕', ''), tagged(), '나눔고딕'],
    ['Korean text, only the Hang entry', theme('', 'KoPub돋움체'), tagged(), 'KoPub돋움체'],
    ['untagged text, Hang entry', theme('나눔고딕', 'KoPub돋움체'), untagged(), '나눔고딕'],
    [
      'English-tagged text, Hang entry',
      theme('나눔고딕', 'KoPub돋움체'),
      '<a:rPr lang="en-US"/>',
      '나눔고딕',
    ],
    [
      'altLang Korean, Hang entry',
      theme('나눔고딕', 'KoPub돋움체'),
      '<a:rPr lang="en-US" altLang="ko-KR"/>',
      'KoPub돋움체',
    ],
  ])('%s', async (_name, fonts, rPr, face) => {
    expect(await drawn(fonts, rPr)).toEqual({ fontFamily: face, latinFamily: 'Consolas' })
  })

  it('takes the theme face for Hangul when the run names a Latin one', async () => {
    expect(await drawn(theme('나눔고딕', ''), tagged(LATIN_ONLY))).toEqual({
      fontFamily: '나눔고딕',
      latinFamily: 'Georgia',
    })
  })

  it('takes the theme face for Latin when the run names an East Asian one', async () => {
    expect(await drawn(theme('나눔고딕', ''), tagged('<a:ea typeface="바탕"/>'))).toEqual({
      fontFamily: '바탕',
      latinFamily: 'Consolas',
    })
  })

  it('goes by the language of the level default when the run has none', async () => {
    const level = (tags: string): string =>
      `<p:defaultTextStyle><a:lvl1pPr><a:defRPr ${tags}><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/></a:defRPr></a:lvl1pPr></p:defaultTextStyle>`
    const face = async (rPr: string, tags: string) =>
      (await drawn(theme('나눔고딕', 'KoPub돋움체'), rPr, level(tags))).fontFamily
    expect(await face(untagged(), 'lang="ko-KR"')).toBe('KoPub돋움체')
    expect(await face(untagged(), 'lang="en-US"')).toBe('나눔고딕')
    expect(await face('<a:rPr lang="en-US"/>', 'lang="ko-KR"')).toBe('나눔고딕')
    expect(await face('<a:rPr lang="en-US"/>', 'lang="en-US" altLang="ko-KR"')).toBe('KoPub돋움체')
  })
})
