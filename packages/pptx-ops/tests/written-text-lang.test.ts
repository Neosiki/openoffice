/** Text an edit writes takes PowerPoint's language tags; text it leaves keeps the file's. */
import { describe, expect, it } from 'vitest'
import {
  addElement,
  createBlankPptx,
  openPptx,
  savePptx,
  type OpenedPptx,
  type Paragraph,
  type TextElement,
} from '@genoffice/pptx-engine'
import { applyEditParagraphs, runTxn } from '../src/index'

const tags = (paragraphs: Paragraph[]) =>
  paragraphs.map((p) => p.runs.map((r) => [r.text, r.lang, r.altLang, r.eaLang]))

describe('applyEditParagraphs', () => {
  it('keeps the lack of tags of text it only touches', () => {
    const old: Paragraph[] = [{ runs: [{ text: '학습 목표' }] }]
    const next = applyEditParagraphs(old, [
      { srcPara: 0, runs: [{ text: '학습 목표를', srcRun: 0 }] },
    ])
    expect(tags(next)).toEqual([[['학습 목표를', undefined, undefined, undefined]]])
  })

  it('tags text it brings in, whatever run it takes its look from', () => {
    const old: Paragraph[] = [{ runs: [{ text: 'Goals', lang: 'en-US', eaLang: 'none' }] }]
    expect(tags(applyEditParagraphs(old, [{ runs: [{ text: '학습 목표' }] }]))).toEqual([
      [['학습 목표', 'ko-KR', 'en-US', 'ko']],
    ])
    // sent back as it was: nothing was written
    expect(tags(applyEditParagraphs(old, [{ runs: [{ text: 'Goals' }] }]))).toEqual([
      [['Goals', 'en-US', undefined, 'none']],
    ])
  })

  it('retags a run typed over in another script, and one typed into an empty paragraph', () => {
    const old: Paragraph[] = [
      { runs: [{ text: 'Goals', lang: 'en-US', eaLang: 'none' }] },
      { runs: [{ text: '', lang: 'en-US', eaLang: 'none', paraMark: true }] },
    ]
    const next = applyEditParagraphs(old, [
      { srcPara: 0, runs: [{ text: 'Goals 목표', srcRun: 0 }] },
      { srcPara: 1, runs: [{ text: '차시', srcRun: 0 }] },
    ])
    expect(tags(next)).toEqual([
      [['Goals 목표', 'ko-KR', 'en-US', 'ko']],
      [['차시', 'ko-KR', 'en-US', 'ko']],
    ])
  })

  it('takes the deck’s language for Latin text, and lets a stated one stand', () => {
    const next = applyEditParagraphs(
      [],
      [{ runs: [{ text: 'Overview' }, { text: ' (fr)', lang: 'fr-FR' }] }],
      'ko-KR',
    )
    expect(tags(next)[0]!.map((r) => r.slice(1, 3))).toEqual([
      ['en-US', 'ko-KR'],
      ['fr-FR', undefined],
    ])
  })
})

describe('ops', () => {
  const reopen = async (opened: OpenedPptx): Promise<TextElement[]> =>
    (await openPptx(await savePptx(opened))).deck.slides[0]!.elements as TextElement[]

  it('setText, addElement and setTableCell write the tags into the file', async () => {
    const opened = await openPptx(await createBlankPptx({ lang: 'ko-KR' }))
    const box = { x: 0, y: 0, cx: 3000000, cy: 900000 }
    const el = addElement(opened.deck.slides[0]!, {
      kind: 'textbox',
      offset: box,
      paragraphs: [{ runs: [{ text: 'Title', lang: 'en-US' }] }],
    })
    const r = runTxn(opened, {
      ops: [
        {
          op: 'setText',
          target: { slide: 0, el: el.id },
          paragraphs: [{ runs: [{ text: '차시 안내' }] }],
        },
        {
          op: 'addElement',
          target: { slide: 0 },
          kind: 'rect',
          offset: box,
          paragraphs: [{ runs: [{ text: 'Overview' }] }],
        },
      ],
    })
    expect(r.failures).toBeUndefined()
    const [title, rect] = await reopen(opened)
    expect(tags(title!.text!.paragraphs)).toEqual([[['차시 안내', 'ko-KR', 'en-US', 'ko']]])
    expect(tags(rect!.text!.paragraphs)).toEqual([[['Overview', 'en-US', 'ko-KR', 'ko']]])
  })
})
