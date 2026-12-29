/** insertObject and setObjectDefault: what the Insert tab draws, and "Set as Default …". */
import { beforeEach, describe, expect, it } from 'vitest'
import { createBlankPptx, openPptx, parseMasterPart, type OpenedPptx } from '@genoffice/pptx-engine'
import { runTxn, type Op } from '../src/ops/index'

const THEME = 'ppt/theme/theme1.xml'
const MASTER = 'ppt/slideMasters/slideMaster1.xml'
const offset = { x: 0, y: 0, cx: 914400, cy: 914400 }

let opened: OpenedPptx
beforeEach(async () => {
  opened = await openPptx(await createBlankPptx())
})

const run = (...ops: Op[]) => runTxn(opened, { ops })
const add = (kind: string, more: object = {}): string => {
  const r = run({ op: 'insertObject', target: { slide: 0 }, kind, offset, ...more })
  return r.records![0]!.created![0]!
}

describe('insertObject', () => {
  it('puts an empty object of the look new ones have on the slide', () => {
    const el = opened.deck.slides[0]!
    const id = add('rect', { name: 'Rectangle' })
    expect(el.elements.at(-1)).toMatchObject({
      id,
      name: expect.stringMatching(/^Rectangle \d+$/),
      presetGeometry: 'rect',
      fill: { type: 'solid' },
      text: { anchor: 'middle' },
    })
    expect(el.structureDirty).toBe(true)
  })

  it('goes onto the master being edited, and into its part', () => {
    const master = parseMasterPart(opened.archive, MASTER)!
    const r = runTxn(opened, {
      ops: [{ op: 'insertObject', target: { part: MASTER }, kind: 'chevron', offset }],
      parts: new Map([[MASTER, master]]),
    })
    expect(master.elements.at(-1)!.id).toBe(r.records![0]!.created![0])
    expect(opened.archive.readText(MASTER)).toContain('prst="chevron"')
  })

  it.each([
    [{ kind: '' }, /"kind"/],
    [{ kind: 'rect', wrap: 'tight' }, /"wrap"/],
    [{ kind: 'rect', name: 3 }, /"name"/],
    [{ kind: 'rect', offset: { x: 0 } }, /offset/],
  ])('refuses %j and leaves the slide as it was', (fields, why) => {
    const before = opened.deck.slides[0]!.elements.length
    const r = run({ op: 'insertObject', target: { slide: 0 }, offset, ...fields })
    expect(r.applied).toBe(false)
    expect(r.failures![0]!.error).toMatch(why)
    expect(opened.deck.slides[0]!.elements).toHaveLength(before)
  })
})

describe('setObjectDefault', () => {
  it('keeps the look in the theme, and says as what', () => {
    const kinds = { rect: 'shape', line: 'line', textbox: 'textbox' }
    for (const [kind, became] of Object.entries(kinds)) {
      const el = add(kind)
      const r = run({ op: 'setObjectDefault', target: { slide: 0, el } })
      expect(r.records![0]!.after).toEqual({ default: became })
    }
    const theme = opened.archive.readText(THEME)!
    expect(theme).toMatch(/<a:spDef>.*<a:lnDef>.*<a:txDef>/s)
  })

  it('is undone with the rest of a transaction that fails', () => {
    const el = add('rect')
    const before = opened.archive.readText(THEME)
    const gone: Op = { op: 'deleteElement', target: { slide: 0, el } }
    // both are planned for a slide that has the element; the second finds it gone
    const r = run({ op: 'setObjectDefault', target: { slide: 0, el } }, gone, gone)
    expect(r.applied).toBe(false)
    expect(opened.archive.readText(THEME)).toBe(before)
  })

  it('needs an object new ones can look like', () => {
    const table = run({ op: 'addTable', target: { slide: 0 }, rows: 2, cols: 2, offset })
    const el = table.records![0]!.created![0]!
    const r = run({ op: 'setObjectDefault', target: { slide: 0, el } })
    expect(r.applied).toBe(false)
  })
})
