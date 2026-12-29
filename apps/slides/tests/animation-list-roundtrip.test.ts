/**
 * The renderer sends the slide's whole animation list back on any edit. What the main process
 * hands it must therefore say everything the file does, or a change to one effect takes
 * something away from the others.
 */
import {
  animTargets,
  appendRawElements,
  createBlankPptx,
  getSlideAnimations,
  openPptx,
  savePptx,
  setSlideAnimations,
  type OpenedPptx,
  type SlideAnimation,
} from '@genoffice/pptx-engine'
import { runTxn } from '@genoffice/pptx-ops'
import { beforeEach, describe, expect, it } from 'vitest'
import { animationItems } from '../src/main/anim-targets'

const sp = (id: number, name: string) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
  '<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3000000" cy="1000000"/></a:xfrm>' +
  '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>' +
  '<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>x</a:t></a:r></a:p></p:txBody></p:sp>'
const grp = (id: number, inner: string) =>
  `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
  '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="3000000" cy="1000000"/>' +
  `<a:chOff x="0" y="0"/><a:chExt cx="3000000" cy="1000000"/></a:xfrm></p:grpSpPr>${inner}</p:grpSp>`

const base = { trigger: 'onClick' as const, durationMs: 500, delayMs: 0 }
const EFFECTS: SlideAnimation[] = [
  { ...base, spid: 10, effect: 'wheel', durationMs: 2000, variant: 'spokes4' },
  { ...base, spid: 10, effect: 'flyIn', direction: 'topLeft', trigger: 'afterPrev', delayMs: 250 },
  { ...base, spid: 11, effect: 'motionPath', durationMs: 2000, motionPath: 'M 0 0 L 0.1 0.2' },
  { ...base, spid: 21, effect: 'fade' },
  { ...base, spid: 11, effect: 'fadeOut', triggerSpid: 10 },
]

let opened: OpenedPptx
const slide = () => opened.deck.slides[0]!
const names = (el?: { name?: string }) => el?.name ?? 'Object'

beforeEach(async () => {
  opened = await openPptx(await createBlankPptx())
  appendRawElements(opened, 0, [sp(10, 'Title'), sp(11, 'Answer'), grp(20, sp(21, 'Member'))])
  setSlideAnimations(slide(), EFFECTS)
  opened = await openPptx(await savePptx(opened))
})

describe('the animation list handed to the renderer', () => {
  it('names a member with its group, and what an effect is triggered by', () => {
    const items = animationItems(slide(), names)
    expect(items.map((a) => [a.targetName, a.effect])).toEqual([
      ['Title', 'wheel'],
      ['Title', 'flyIn'],
      ['Answer', 'motionPath'],
      ['Member', 'fade'],
      ['Answer', 'fadeOut'],
    ])
    const group = slide().elements.find((e) => e.type === 'group')!
    expect(items[3]!.groupId).toBe(group.id)
    expect(items[4]).toMatchObject({
      triggerId: animTargets(slide()).get(10)!.el.id,
      triggerName: 'Title',
    })
  })

  it('written back as it is changes nothing in the file', () => {
    const was = getSlideAnimations(slide())
    expect(was).toHaveLength(EFFECTS.length)
    const items = animationItems(slide(), names).map(
      ({ targetName: _t, triggerName: _n, ...rest }) => rest,
    )
    const r = runTxn(opened, { ops: [{ op: 'setAnimations', target: { slide: 0 }, items }] })
    expect(r.failures).toBeUndefined()
    expect(getSlideAnimations(slide())).toEqual(was)
  })

  it('deleting one effect leaves the others as the file wrote them', () => {
    const was = getSlideAnimations(slide())
    const items = animationItems(slide(), names)
      .slice(1)
      .map(({ targetName: _t, triggerName: _n, ...rest }) => rest)
    const r = runTxn(opened, { ops: [{ op: 'setAnimations', target: { slide: 0 }, items }] })
    expect(r.failures).toBeUndefined()
    expect(getSlideAnimations(slide())).toEqual(was.slice(1))
  })
})
