import { beforeEach, describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import {
  createBlankPptx,
  materializeSlide,
  openPptx,
  patchSlideXml,
  savePptx,
  type OpenedPptx,
  type TableElement,
  type TextElement,
  type TextRun,
} from '@genoffice/pptx-engine'
import { runTxn } from '../src/ops/executor'
import type { Op } from '../src/ops/registry'
import '../src/ops/index'

// Text put on a slide says nothing of its own look: its colour, face and size are the theme's.
// The model has to know that, or the box is drawn black on a dark slide and the first letter
// typed writes the black down.

let opened: OpenedPptx

/** A dark deck: its text colour is the light one of the theme. */
async function darkDeck(lang?: string): Promise<OpenedPptx> {
  const zip = await JSZip.loadAsync(await createBlankPptx(lang ? { lang } : {}))
  const edit = async (path: string, change: (xml: string) => string) =>
    zip.file(path, change(await zip.file(path)!.async('string')))
  await edit('ppt/slideMasters/slideMaster1.xml', (xml) =>
    xml.replace(/<p:clrMap\b[^>]*>/, (tag) =>
      tag
        .replace(/bg1="[^"]*"/, 'bg1="dk1"')
        .replace(/tx1="[^"]*"/, 'tx1="lt1"')
        .replace(/bg2="[^"]*"/, 'bg2="dk2"')
        .replace(/tx2="[^"]*"/, 'tx2="lt2"'),
    ),
  )
  await edit('ppt/theme/theme1.xml', (xml) =>
    xml
      .replace(/<a:lt1>[\s\S]*?<\/a:lt1>/, '<a:lt1><a:srgbClr val="F4F1E8"/></a:lt1>')
      .replace(/<a:latin typeface="[^"]*"/g, '<a:latin typeface="Georgia"'),
  )
  return openPptx(await zip.generateAsync({ type: 'uint8array' }))
}

beforeEach(async () => {
  opened = await darkDeck('en-US')
})

const run = (...ops: Op[]): string[] => {
  const done = runTxn(opened, { ops })
  expect(done.failures).toBeUndefined()
  return done.records!.flatMap((r) => r.created ?? [])
}
const element = <T>(id: string): T =>
  opened.deck.slides[0]!.elements.find((e) => e.id === id) as unknown as T
const firstRun = (id: string): TextRun => element<TextElement>(id).text!.paragraphs[0]!.runs[0]!
/** What the slide's one box is written as */
const boxXml = (): string => /<p:sp>[\s\S]*<\/p:sp>/.exec(patchSlideXml(opened.deck.slides[0]!))![0]
const runProps = (): string => /<a:rPr\b[\s\S]*?(?:\/>|<\/a:rPr>)/.exec(boxXml())?.[0] ?? ''
const type = (id: string, text: string, look: Partial<TextRun> = {}): void => {
  run({
    op: 'setText',
    target: { slide: 0, el: id },
    paragraphs: [{ srcPara: 0, runs: [{ text, srcRun: 0, ...look }] }],
  })
}
/** What the text editor sends back of a run it only showed */
const asShown = { bold: false, italic: false, underline: false, strike: false }

const offset = { x: 1_000_000, y: 1_000_000, cx: 4_000_000, cy: 600_000 }
const target = { slide: 0 }
const note = (): Op => ({
  op: 'addElement',
  target,
  kind: 'textbox',
  offset,
  paragraphs: [{ runs: [{ text: 'Note' }] }],
})

describe('text put on a slide', () => {
  it('takes the colour, face and size of the theme', () => {
    const [id] = run(note())
    expect(firstRun(id!)).toMatchObject({
      color: '#F4F1E8',
      colorInherited: true,
      fontFamily: 'Georgia',
      fontImplicit: true,
    })
  })

  it('says nothing of them in the file, before and after more is typed', async () => {
    const [id] = run(note())
    const { color, fontFamily } = firstRun(id!)
    expect(runProps()).not.toMatch(/solidFill|typeface| b=| i=| sz=/)
    type(id!, 'Notes to read', { ...asShown, color, fontFamily, fontSize: 18 })
    expect(boxXml()).toContain('Notes to read')
    expect(runProps()).not.toMatch(/solidFill|typeface| b=| i=| sz=/)
    const saved = await openPptx(await savePptx(opened))
    const box = saved.deck.slides[0]!.elements.at(-1) as TextElement
    expect(box.text!.paragraphs[0]!.runs[0]).toMatchObject({
      text: 'Notes to read',
      color: '#F4F1E8',
      colorInherited: true,
    })
  })

  it('is not given the black it is drawn in where the deck states no colour', async () => {
    opened = await darkDeck()
    const [id] = run(note())
    expect(firstRun(id!).color).toBeUndefined()
    type(id!, 'Notes', { ...asShown, color: '#000000' })
    expect(runProps()).not.toMatch(/solidFill| b=| i=/)
    type(id!, 'Notes', { ...asShown, color: '#C00000' })
    expect(runProps()).toContain('<a:srgbClr val="C00000"/>')
  })

  it('keeps what it was given', () => {
    const [id] = run({
      ...note(),
      paragraphs: [{ runs: [{ text: 'Note', color: '#C00000', fontSize: 28, bold: true }] }],
    })
    expect(firstRun(id!)).toMatchObject({ color: '#C00000', fontSize: 28, bold: true })
    expect(firstRun(id!).colorInherited).toBeUndefined()
  })

  it('is the theme’s and the table style’s in the cells of a new table', () => {
    const [id] = run({ op: 'addTable', target, rows: 2, cols: 2, offset })
    const said = (row: number): TextRun => {
      const table = opened.deck.slides[0]!.elements.at(-1) as TableElement
      return table.rows[row]![0]!.text!.paragraphs[0]!.runs[0]!
    }
    run(
      ...['Head', 'Cell'].map((text, row) => ({
        op: 'setTableCell',
        target: { slide: 0, el: id! },
        row,
        col: 0,
        // as the editor sends it: the header row is shown bold
        paragraphs: [{ srcPara: 0, runs: [{ text, srcRun: 0, ...asShown, bold: !row }] }],
      })),
    )
    expect(patchSlideXml(opened.deck.slides[0]!)).not.toMatch(/ [bi]="[01]"/)
    expect(said(0)).toMatchObject({ text: 'Head', bold: true, boldImplicit: true })
    expect(said(1)).toMatchObject({ text: 'Cell', bold: false, fontFamily: 'Georgia' })
    expect(said(1).colorInherited).toBe(true)
    run({ op: 'setTableStyle', target: { slide: 0, el: id! }, firstRow: false })
    materializeSlide(opened, 0)
    expect(said(0)).toMatchObject({ text: 'Head', bold: false })
  })

  it('is the theme’s in the box of a new equation', () => {
    const [id] = run({ op: 'insertEquation', target, box: offset, latex: 'x^2' })
    expect(firstRun(id!)).toMatchObject({ color: '#F4F1E8', colorInherited: true })
  })
})
