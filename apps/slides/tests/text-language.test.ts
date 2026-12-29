/**
 * Review > Language on a deck that names no language: every object with text is marked, and the
 * Hangul that broke inside words then breaks at spaces, as in PowerPoint.
 */
import {
  appendRawElements,
  createBlankPptx,
  openPptx,
  type GroupElement,
  type OpenedPptx,
} from '@genoffice/pptx-engine'
import { runTxn } from '@genoffice/pptx-ops'
import { buildRenderSlide, type RenderNode, type RenderSlide } from '@genoffice/pptx-render'
import { beforeEach, describe, expect, it } from 'vitest'
import { textLanguageEdits } from '../src/main/text-language'
import { readScopeLanguages } from '../src/renderer/text-language'

const T = '학습자가 스스로 질문을 만들고 서로의 생각을 나누며 깊이 있는 이해로 나아간다'
const body = (text: string) =>
  `<p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr sz="1400"/><a:t>${text}</a:t></a:r></a:p></p:txBody>`
const sp = (id: number, text: string) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="S${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
  '<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1500000" cy="3000000"/></a:xfrm>' +
  `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>${text ? body(text) : ''}</p:sp>`
const grp = (id: number, inner: string) =>
  `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="G${id}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
  '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1500000" cy="3000000"/>' +
  `<a:chOff x="0" y="0"/><a:chExt cx="1500000" cy="3000000"/></a:xfrm></p:grpSpPr>${inner}</p:grpSp>`
const table = (id: number, text: string) =>
  `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="T${id}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>` +
  '<p:xfrm><a:off x="0" y="0"/><a:ext cx="1500000" cy="400000"/></p:xfrm><a:graphic>' +
  '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr/>' +
  `<a:tblGrid><a:gridCol w="1500000"/></a:tblGrid><a:tr h="400000"><a:tc>${body(text).replace(/p:txBody/g, 'a:txBody')}<a:tcPr/></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`

let opened: OpenedPptx
const slide = () => opened.deck.slides[0]!
const render = (): RenderSlide => buildRenderSlide(slide(), opened.deck.size, { fitWidthPx: 1280 })
const splitWords = (nodes: RenderNode[]): number => {
  let split = 0
  for (const node of nodes) {
    if (node.type === 'group') split += splitWords(node.children)
    if (node.type !== 'shape' || !node.text) continue
    let at = 0
    const lines = node.text.lines.map((l) =>
      l.runs
        .map((r) => r.text)
        .join('')
        .trim(),
    )
    for (const line of lines.slice(0, -1)) {
      at = T.indexOf(line, at) + line.length
      if (T[at] !== ' ') split++
    }
  }
  return split
}

beforeEach(async () => {
  opened = await openPptx(await createBlankPptx())
  appendRawElements(opened, 0, [
    sp(10, T),
    sp(11, ''),
    grp(20, sp(21, T) + grp(22, sp(23, T))),
    table(30, '차시'),
  ])
})

describe('Review > Language', () => {
  it('marks shapes, group members at any depth and tables, and Hangul stops breaking inside words', () => {
    expect(splitWords(render().nodes)).toBeGreaterThan(0)
    const edits = textLanguageEdits(opened.deck.slides, { lang: 'ko-KR' })
    expect(edits).toHaveLength(4)
    const group = slide().elements.find((e) => e.type === 'group')!
    expect(edits.map((e) => e.group ?? null)).toEqual([null, group.id, group.id, null])

    const r = runTxn(opened, { ops: edits })
    expect(r.failures).toBeUndefined()
    const { nodes } = render()
    expect(splitWords(nodes)).toBe(0)
    expect(
      readScopeLanguages({
        slides: [render()],
        slide: render(),
        selectedIds: [],
        findNodeCtx: () => null,
      } as never),
    ).toEqual({
      document: { lang: 'ko-KR', hangul: true },
      slide: { lang: 'ko-KR', hangul: true },
      selected: null,
    })
  })

  it('keeps to the slide and the objects asked for; a group stands for its members', () => {
    const [first] = slide().elements
    const group = slide().elements.find((e) => e.type === 'group') as GroupElement
    const ids = (sourceIds?: string[], slideIndex = 0) =>
      textLanguageEdits(opened.deck.slides, {
        lang: 'ko-KR',
        slideIndex,
        ...(sourceIds ? { sourceIds } : {}),
      }).map((e) => e.target!.el)
    expect(ids([first!.id])).toEqual([first!.id])
    expect(ids([group.id])).toHaveLength(2)
    expect(ids([group.children[0]!.id])).toEqual([group.children[0]!.id])
    expect(ids(undefined, 1)).toEqual([])
  })
})

it('sees Hangul written in its parts', async () => {
  const deck = await openPptx(await createBlankPptx())
  appendRawElements(deck, 0, [sp(2, '학습 목표'.normalize('NFD'))])
  const shown = buildRenderSlide(deck.deck.slides[0]!, deck.deck.size, { fitWidthPx: 1280 })
  const now = readScopeLanguages({
    slides: [shown],
    slide: shown,
    selectedIds: [],
    findNodeCtx: () => undefined,
  } as unknown as Parameters<typeof readScopeLanguages>[0])
  expect(now.slide.hangul).toBe(true)
})
