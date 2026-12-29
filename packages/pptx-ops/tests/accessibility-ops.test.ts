import { describe, expect, it } from 'vitest'
import {
  accessibilityFacts,
  addChart,
  addElement,
  createBlankPptx,
  openPptx,
  savePptx,
  spokenAltText,
  type OpenedPptx,
} from '@genoffice/pptx-engine'
import { runTxn } from '../src/index'

const run = (opened: OpenedPptx, op: Record<string, unknown>) =>
  runTxn(opened, { ops: [{ target: { slide: 0 }, ...op } as never] })
const first = (opened: OpenedPptx) => opened.deck.slides[0]!.elements[0]!
const facts = (opened: OpenedPptx) => accessibilityFacts(opened.deck.slides[0]!)
const box = { x: 914400, y: 914400, cx: 1828800, cy: 914400 }

async function deck(): Promise<OpenedPptx> {
  const opened = await openPptx(await createBlankPptx())
  addElement(opened.deck.slides[0]!, { kind: 'rect', offset: box })
  return openPptx(await savePptx(opened))
}

describe('describing an object', () => {
  it('is either a text or the mark of a decoration', async () => {
    let opened = await deck()
    expect(facts(opened).objects[0]).toMatchObject({ altMissing: true, decorative: false })
    run(opened, {
      op: 'setElementAltText',
      target: { slide: 0, el: first(opened).id },
      decorative: true,
    })
    opened = await openPptx(await savePptx(opened))
    expect(facts(opened).objects[0]).toMatchObject({ altMissing: false, decorative: true })
    // the id it had there is kept beside the mark
    expect(first(opened).anchor.originalXml.match(/<a:extLst>/g)).toHaveLength(1)
    run(opened, {
      op: 'setElementAltText',
      target: { slide: 0, el: first(opened).id },
      text: 'A <blue> box',
    })
    opened = await openPptx(await savePptx(opened))
    expect(facts(opened).objects[0]).toMatchObject({ alt: 'A <blue> box', decorative: false })
    expect(first(opened).anchor.originalXml).not.toContain('decorative')
  })

  it('leaves a chart of this app one that is edited here', async () => {
    let opened = await openPptx(await createBlankPptx())
    addChart(opened, 0, {
      kind: 'bar',
      offset: box,
      categories: ['a', 'b'],
      series: [{ name: 's', values: [1, 2] }],
    })
    expect(spokenAltText(first(opened))).toBe('')
    expect(facts(opened).objects[0]!.altMissing).toBe(true)
    run(opened, {
      op: 'setElementAltText',
      target: { slide: 0, el: first(opened).id },
      text: 'Sales went up',
    })
    opened = await openPptx(await savePptx(opened))
    expect(first(opened)).toMatchObject({ type: 'chart', descr: 'aislides-chart' })
    expect(spokenAltText(first(opened))).toBe('Sales went up')
    run(opened, {
      op: 'setChart',
      target: { slide: 0, el: first(opened).id },
      patch: { title: 'Sales' },
    })
    opened = await openPptx(await savePptx(opened))
    expect(spokenAltText(first(opened))).toBe('Sales went up')
  })
})

describe('addTitle', () => {
  it('is read first, and hidden it stands above the slide', async () => {
    const opened = await deck()
    const r = run(opened, { op: 'addTitle', text: '매출 요약', hidden: true })
    expect(r.applied).toBe(true)
    const saved = await openPptx(await savePptx(opened))
    expect(facts(saved)).toMatchObject({ title: '매출 요약', titleId: first(saved).id })
    const { offset } = first(saved).transform
    expect(offset.y + offset.cy).toBe(0)
    expect(first(saved).anchor.originalXml).toContain('lang="ko-KR"')
    expect(run(saved, { op: 'addTitle', text: 'again' }).applied).toBe(false)
  })
})
