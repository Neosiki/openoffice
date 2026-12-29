import { beforeEach, describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import {
  createBlankPptx,
  openPptx,
  patchSlideXml,
  savePptx,
  type GroupElement,
  type OpenedPptx,
  type Paragraph,
  type SlideElement,
  type TableElement,
  type TextElement,
} from '@genoffice/pptx-engine'
import { runTxn } from '../src/ops/executor'
import type { Op } from '../src/ops/registry'
import '../src/ops/index'

// A run draws its Latin letters with one face and its East Asian ones with another, and only
// the deck says which that is. What an edit leaves in the model has to be what the saved file
// says: the box is measured, broken into lines and drawn from it until the deck is reopened.

const THEME = { latin: 'Arial', ea: '바탕' }
const rPr = (attrs: string, faces = ''): string => `<a:rPr ${attrs}>${faces}</a:rPr>`
const BOTH = '<a:latin typeface="Consolas"/><a:ea typeface="굴림"/>'

/** [run properties, text before the edit, text after it] */
const EDITS: Record<string, [string, string, string]> = {
  'Hangul into theme-font Latin': [rPr('lang="en-US"'), 'Hello', '안녕 Hello'],
  'Hangul into a Latin face of its own': [
    rPr('lang="en-US"', '<a:latin typeface="Consolas"/>'),
    'Hello',
    '안녕 Hello',
  ],
  'Hangul into a run that names both': [rPr('lang="en-US"', BOTH), 'Hello', '안녕 Hello'],
  'Latin alone left of Hangul': [rPr('lang="ko-KR"', BOTH), '안녕 Hello', 'Hello'],
  'Latin over theme-font Hangul': [rPr('lang="ko-KR"'), '안녕', 'Hello'],
  'symbols into Latin': [rPr('lang="en-US"', BOTH), 'Hello', 'Hello × ①'],
  'text into an empty box': ['', '', '안녕'],
  'all Hangul taken out': [rPr('lang="ko-KR"', BOTH), '안녕', ''],
  'two lines in one run': [rPr('lang="en-US"', BOTH), 'Hello', 'Hello\n안녕'],
}

const xfrm = '<a:xfrm><a:off x="0" y="0"/><a:ext cx="4000000" cy="900000"/></a:xfrm>'
const para = (props: string, text: string): string =>
  text ? `<a:p><a:r>${props}<a:t>${text}</a:t></a:r></a:p>` : '<a:p/>'
const shape = (id: number, name: string, body: string): string =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
  `<p:txBody><a:bodyPr/><a:lstStyle/>${body}</p:txBody></p:sp>`

const list = Object.entries(EDITS)
const elements =
  list.map(([, [props, text]], i) => shape(100 + i, `s${i}`, para(props, text))).join('') +
  `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="50" name="g"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${xfrm.replace('</a:xfrm>', '<a:chOff x="0" y="0"/><a:chExt cx="4000000" cy="900000"/></a:xfrm>')}</p:grpSpPr>` +
  `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="51" name="inner"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${xfrm.replace('</a:xfrm>', '<a:chOff x="0" y="0"/><a:chExt cx="4000000" cy="900000"/></a:xfrm>')}</p:grpSpPr>` +
  `${list.map(([, [props, text]], i) => shape(200 + i, `m${i}`, para(props, text))).join('')}</p:grpSp></p:grpSp>` +
  `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="60" name="t"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${xfrm.replaceAll('a:xfrm', 'p:xfrm')}` +
  `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/><a:tblGrid><a:gridCol w="4000000"/></a:tblGrid>` +
  list
    .map(
      ([, [props, text]]) =>
        `<a:tr h="900000"><a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${para(props, text)}</a:txBody><a:tcPr/></a:tc></a:tr>`,
    )
    .join('') +
  `</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`

let opened: OpenedPptx

beforeEach(async () => {
  const zip = await JSZip.loadAsync(await createBlankPptx())
  const theme = 'ppt/theme/theme1.xml'
  zip.file(
    theme,
    (await zip.file(theme)!.async('string'))
      .replace(/<a:latin typeface="[^"]*"/g, `<a:latin typeface="${THEME.latin}"`)
      .replace(/<a:ea typeface="[^"]*"/g, `<a:ea typeface="${THEME.ea}"`)
      .replace(/<a:font script="Hang"[^>]*\/>/g, ''),
  )
  const path = 'ppt/slides/slide1.xml'
  const xml = await zip.file(path)!.async('string')
  zip.file(path, xml.replace('</p:spTree>', `${elements}</p:spTree>`))
  opened = await openPptx(await zip.generateAsync({ type: 'uint8array' }))
})

const named = <T>(deck: OpenedPptx, name: string): T => {
  const walk = (els: SlideElement[]): SlideElement | undefined => {
    for (const el of els) {
      if (el.name === name) return el
      const below = el.type === 'group' ? walk((el as GroupElement).children) : undefined
      if (below) return below
    }
    return undefined
  }
  return walk(deck.deck.slides[0]!.elements) as T
}

const faces = (paragraphs: Paragraph[]) =>
  paragraphs.map((p) =>
    p.runs
      .filter((r) => r.text !== '\n')
      .map((r) => [r.fontFamily, r.latinFamily, r.eaFamily, r.fontScriptHint, r.eaLang]),
  )

const run = (...ops: Op[]): void => {
  const done = runTxn(opened, { ops })
  expect(done.failures).toBeUndefined()
}
const typed = (text: string) => [{ srcPara: 0, runs: [{ text, srcRun: 0 }] }]

/** The three places text is typed in. */
const places = {
  shape: {
    body: (d: OpenedPptx, i: number) => named<TextElement>(d, `s${i}`).text!.paragraphs,
    edit: (i: number, text: string): Op => ({
      op: 'setText',
      target: { slide: 0, el: named<TextElement>(opened, `s${i}`).id },
      paragraphs: typed(text),
    }),
  },
  'member of a subgroup': {
    body: (d: OpenedPptx, i: number) => named<TextElement>(d, `m${i}`).text!.paragraphs,
    edit: (i: number, text: string): Op => ({
      op: 'setText',
      group: named<GroupElement>(opened, 'g').id,
      target: { slide: 0, el: named<TextElement>(opened, `m${i}`).id },
      paragraphs: typed(text),
    }),
  },
  'table cell': {
    body: (d: OpenedPptx, i: number) => named<TableElement>(d, 't').rows[i]![0]!.text!.paragraphs,
    edit: (i: number, text: string): Op => ({
      op: 'setTableCell',
      target: { slide: 0, el: named<TableElement>(opened, 't').id },
      row: i,
      col: 0,
      paragraphs: typed(text),
    }),
  },
}

describe.each(Object.entries(places))('text typed into a %s', (_place, { body, edit }) => {
  it.each(list.map(([name], i) => [name, i] as const))('%s', async (_name, i) => {
    run(edit(i, list[i]![1][2]))
    const now = faces(body(opened, i))
    const saved = await openPptx(await savePptx(opened))
    // A run of two lines is two runs in the file; it draws with the faces of the Hangul one
    const read = faces(body(saved, i)).map((p) => (p.length > 1 ? [p.at(-1)!] : p))
    expect(now).toEqual(read)
  })

  it('is settled for every edit of one transaction', async () => {
    run(...list.map(([, [, , after]], i) => edit(i, after)))
    const saved = await openPptx(await savePptx(opened))
    list.forEach(([name], i) => {
      if (name === 'two lines in one run') return
      expect(faces(body(opened, i)), name).toEqual(faces(body(saved, i)))
    })
  })
})

describe('the faces an edit settles', () => {
  it('are not written into the file', () => {
    const at = list.findIndex(([name]) => name === 'Hangul into theme-font Latin')
    run(places.shape.edit(at, '안녕 Hello'))
    expect(named<TextElement>(opened, `s${at}`).text!.paragraphs[0]!.runs[0]).toMatchObject({
      fontFamily: THEME.ea,
      latinFamily: THEME.latin,
    })
    const box = new RegExp(`name="s${at}"[\\s\\S]*?</p:sp>`).exec(
      patchSlideXml(opened.deck.slides[0]!),
    )![0]
    expect(box).toContain('안녕 Hello')
    expect(box).not.toContain('typeface=')
  })

  it('stay the font the same edit gave the text', async () => {
    const at = list.findIndex(([name]) => name === 'Hangul into a run that names both')
    const el = named<TextElement>(opened, `s${at}`)
    run({
      op: 'setText',
      target: { slide: 0, el: el.id },
      paragraphs: [{ srcPara: 0, runs: [{ text: '안녕 Hello', srcRun: 0, fontFamily: '돋움' }] }],
    })
    const now = faces(named<TextElement>(opened, `s${at}`).text!.paragraphs)
    expect(now[0]![0]!.slice(0, 3)).toEqual(['돋움', undefined, undefined])
    const saved = await openPptx(await savePptx(opened))
    expect(faces(named<TextElement>(saved, `s${at}`).text!.paragraphs)).toEqual(now)
  })

  it('follow find and replace', async () => {
    run({ op: 'findReplace', find: 'Hello', replace: '안녕' })
    const saved = await openPptx(await savePptx(opened))
    for (const place of Object.values(places))
      list.forEach(([name], i) =>
        expect(faces(place.body(opened, i)), name).toEqual(faces(place.body(saved, i))),
      )
  })
})
