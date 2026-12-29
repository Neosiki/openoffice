/**
 * Every choice of every transition as PowerPoint for Windows writes it, with the time it gives
 * it: read off a deck it saved after each entry of its gallery and each of its Effect Options
 * was picked.
 */
import { describe, expect, it } from 'vitest'
import {
  patchSlideTransitionDurationXml,
  patchSlideTransitionVariantXml,
  patchSlideTransitionXml,
  readSlideTransitionDurationXml,
  readSlideTransitionVariantXml,
  readSlideTransitionXml,
} from '../src/generate'
import {
  TRANSITION_KINDS,
  transitionVariantsOf,
  type SlideTransitionKind,
  type SlideTransitionVariant,
} from '../src/transition-kinds'

const POWERPOINT: Array<[string, SlideTransitionKind, SlideTransitionVariant | null, number]> = [
  ['p159:morph option="byObject"', 'morph', 'byObject', 2000],
  ['p159:morph option="byWord"', 'morph', 'byWord', 2000],
  ['p159:morph option="byChar"', 'morph', 'byChar', 2000],
  ['p:fade', 'fade', 'smoothly', 700],
  ['p:fade thruBlk="1"', 'fade', 'throughBlack', 1000],
  ['p:wipe', 'wipe', 'fromRight', 1000],
  ['p:wipe dir="d"', 'wipe', 'fromTop', 1000],
  ['p:wipe dir="r"', 'wipe', 'fromLeft', 1000],
  ['p:wipe dir="u"', 'wipe', 'fromBottom', 1000],
  ['p:strips dir="ld"', 'wipe', 'fromTopRight', 1000],
  ['p:strips', 'wipe', 'fromBottomRight', 1000],
  ['p:strips dir="rd"', 'wipe', 'fromTopLeft', 1000],
  ['p:strips dir="ru"', 'wipe', 'fromBottomLeft', 1000],
  ['p:split orient="vert"', 'split', 'verticalOut', 1500],
  ['p:split dir="in"', 'split', 'horizontalIn', 1500],
  ['p:split', 'split', 'horizontalOut', 1500],
  ['p:split orient="vert" dir="in"', 'split', 'verticalIn', 1500],
  ['p14:reveal', 'reveal', 'smoothlyFromRight', 3400],
  ['p14:reveal dir="r"', 'reveal', 'smoothlyFromLeft', 3400],
  ['p14:reveal thruBlk="1"', 'reveal', 'throughBlackFromRight', 3400],
  ['p14:reveal thruBlk="1" dir="r"', 'reveal', 'throughBlackFromLeft', 3400],
  ['p:cut', 'cut', 'plain', 100],
  ['p:cut thruBlk="1"', 'cut', 'throughBlack', 500],
  ['p:randomBar dir="vert"', 'randomBars', 'vertical', 1000],
  ['p:randomBar', 'randomBars', 'horizontal', 1000],
  ['p:circle', 'shape', 'circle', 800],
  ['p:diamond', 'shape', 'diamond', 800],
  ['p:plus', 'shape', 'plus', 1000],
  ['p:zoom dir="in"', 'shape', 'in', 1200],
  ['p:zoom', 'shape', 'out', 1200],
  ['p:pull', 'pull', 'fromRight', 750],
  ['p:pull dir="d"', 'pull', 'fromTop', 750],
  ['p:pull dir="r"', 'pull', 'fromLeft', 750],
  ['p:pull dir="u"', 'pull', 'fromBottom', 750],
  ['p:pull dir="ld"', 'pull', 'fromTopRight', 1000],
  ['p:pull dir="lu"', 'pull', 'fromBottomRight', 1000],
  ['p:pull dir="rd"', 'pull', 'fromTopLeft', 1000],
  ['p:pull dir="ru"', 'pull', 'fromBottomLeft', 1000],
  ['p:cover', 'cover', 'fromRight', 1000],
  ['p:cover dir="d"', 'cover', 'fromTop', 1000],
  ['p:cover dir="r"', 'cover', 'fromLeft', 1000],
  ['p:cover dir="u"', 'cover', 'fromBottom', 1000],
  ['p:cover dir="ld"', 'cover', 'fromTopRight', 1000],
  ['p:cover dir="lu"', 'cover', 'fromBottomRight', 1000],
  ['p:cover dir="rd"', 'cover', 'fromTopLeft', 1000],
  ['p:cover dir="ru"', 'cover', 'fromBottomLeft', 1000],
  ['p14:flash', 'flash', null, 1000],
  ['p15:prstTrans prst="fallOver"', 'fallOver', 'left', 2000],
  ['p15:prstTrans prst="fallOver" invX="1"', 'fallOver', 'right', 2000],
  ['p15:prstTrans prst="drape"', 'drape', 'left', 2000],
  ['p15:prstTrans prst="drape" invX="1"', 'drape', 'right', 2000],
  ['p15:prstTrans prst="curtains"', 'curtains', null, 6000],
  ['p15:prstTrans prst="wind"', 'wind', 'right', 2000],
  ['p15:prstTrans prst="wind" invX="1"', 'wind', 'left', 2000],
  ['p15:prstTrans prst="prestige"', 'prestige', null, 2000],
  ['p15:prstTrans prst="fracture"', 'fracture', null, 2000],
  ['p15:prstTrans prst="crush"', 'crush', null, 2000],
  ['p15:prstTrans prst="peelOff"', 'peelOff', 'left', 1250],
  ['p15:prstTrans prst="peelOff" invX="1"', 'peelOff', 'right', 1250],
  ['p15:prstTrans prst="pageCurlDouble"', 'pageCurl', 'doubleLeft', 1250],
  ['p15:prstTrans prst="pageCurlDouble" invX="1"', 'pageCurl', 'doubleRight', 1250],
  ['p15:prstTrans prst="pageCurlSingle"', 'pageCurl', 'singleLeft', 1250],
  ['p15:prstTrans prst="pageCurlSingle" invX="1"', 'pageCurl', 'singleRight', 1250],
  ['p15:prstTrans prst="airplane"', 'airplane', 'right', 1250],
  ['p15:prstTrans prst="airplane" invX="1"', 'airplane', 'left', 1250],
  ['p15:prstTrans prst="origami"', 'origami', 'right', 3250],
  ['p15:prstTrans prst="origami" invX="1"', 'origami', 'left', 3250],
  ['p:dissolve', 'dissolve', null, 1200],
  ['p:checker', 'checkerboard', 'fromLeft', 2500],
  ['p:checker dir="vert"', 'checkerboard', 'fromTop', 2500],
  ['p:blinds dir="vert"', 'blinds', 'vertical', 1600],
  ['p:blinds', 'blinds', 'horizontal', 1400],
  ['p:wheel spokes="1"', 'clock', 'clockwise', 1000],
  ['p14:wheelReverse spokes="1"', 'clock', 'counterclockwise', 1000],
  ['p:wedge', 'clock', 'wedge', 1000],
  ['p14:ripple', 'ripple', 'center', 1400],
  ['p14:ripple dir="ru"', 'ripple', 'fromBottomLeft', 1500],
  ['p14:ripple dir="lu"', 'ripple', 'fromBottomRight', 1500],
  ['p14:ripple dir="ld"', 'ripple', 'fromTopRight', 1500],
  ['p14:ripple dir="rd"', 'ripple', 'fromTopLeft', 1500],
  ['p14:honeycomb', 'honeycomb', null, 4400],
  ['p14:glitter pattern="hexagon"', 'glitter', 'hexagonsFromLeft', 3900],
  ['p14:glitter dir="u" pattern="hexagon"', 'glitter', 'hexagonsFromTop', 3900],
  ['p14:glitter dir="r" pattern="hexagon"', 'glitter', 'hexagonsFromRight', 3900],
  ['p14:glitter dir="d" pattern="hexagon"', 'glitter', 'hexagonsFromBottom', 3900],
  ['p14:glitter', 'glitter', 'diamondsFromLeft', 3900],
  ['p14:glitter dir="u"', 'glitter', 'diamondsFromTop', 3900],
  ['p14:glitter dir="r"', 'glitter', 'diamondsFromRight', 3900],
  ['p14:glitter dir="d"', 'glitter', 'diamondsFromBottom', 3900],
  ['p14:vortex dir="r"', 'vortex', 'fromLeft', 4000],
  ['p14:vortex dir="d"', 'vortex', 'fromTop', 4000],
  ['p14:vortex', 'vortex', 'fromRight', 4000],
  ['p14:vortex dir="u"', 'vortex', 'fromBottom', 4000],
  ['p:push dir="u"', 'push', 'fromBottom', 1000],
  ['p:push dir="r"', 'push', 'fromLeft', 1000],
  ['p:push', 'push', 'fromRight', 1000],
  ['p:push dir="d"', 'push', 'fromTop', 1000],
  ['p14:shred', 'shred', 'stripsIn', 3000],
  ['p14:shred dir="out"', 'shred', 'stripsOut', 3000],
  ['p14:shred pattern="rectangle"', 'shred', 'particlesIn', 3000],
  ['p14:shred pattern="rectangle" dir="out"', 'shred', 'particlesOut', 3000],
  ['p14:switch dir="r"', 'switch', 'right', 1250],
  ['p14:switch dir="l"', 'switch', 'left', 1250],
  ['p14:flip dir="r"', 'flip', 'right', 1250],
  ['p14:flip dir="l"', 'flip', 'left', 1250],
  ['p14:gallery dir="l"', 'gallery', 'fromRight', 1600],
  ['p14:gallery dir="r"', 'gallery', 'fromLeft', 1600],
  ['p14:prism', 'cube', 'fromRight', 1200],
  ['p14:prism dir="u"', 'cube', 'fromBottom', 1200],
  ['p14:prism dir="r"', 'cube', 'fromLeft', 1200],
  ['p14:prism dir="d"', 'cube', 'fromTop', 1200],
  ['p14:doors dir="vert"', 'doors', 'vertical', 1400],
  ['p14:doors', 'doors', 'horizontal', 1400],
  ['p14:prism isInverted="1"', 'box', 'fromRight', 1600],
  ['p14:prism dir="u" isInverted="1"', 'box', 'fromBottom', 1600],
  ['p14:prism dir="r" isInverted="1"', 'box', 'fromLeft', 1600],
  ['p14:prism dir="d" isInverted="1"', 'box', 'fromTop', 1600],
  ['p:comb', 'comb', 'horizontal', 1000],
  ['p:comb dir="vert"', 'comb', 'vertical', 1000],
  ['p14:warp dir="in"', 'zoom', 'in', 900],
  ['p14:warp', 'zoom', 'out', 900],
  ['p:newsflash', 'zoom', 'zoomAndRotate', 1500],
  ['p:random', 'random', null, 1500],
  ['p14:pan dir="u"', 'pan', 'fromBottom', 1300],
  ['p14:pan dir="r"', 'pan', 'fromLeft', 1300],
  ['p14:pan', 'pan', 'fromRight', 1300],
  ['p14:pan dir="d"', 'pan', 'fromTop', 1300],
  ['p14:ferris dir="l"', 'ferrisWheel', 'fromRight', 2000],
  ['p14:ferris dir="r"', 'ferrisWheel', 'fromLeft', 2000],
  ['p14:conveyor dir="l"', 'conveyor', 'fromRight', 1600],
  ['p14:conveyor dir="r"', 'conveyor', 'fromLeft', 1600],
  ['p14:prism isContent="1"', 'rotate', 'fromRight', 2000],
  ['p14:prism dir="u" isContent="1"', 'rotate', 'fromBottom', 2000],
  ['p14:prism dir="r" isContent="1"', 'rotate', 'fromLeft', 1600],
  ['p14:prism dir="d" isContent="1"', 'rotate', 'fromTop', 1600],
  ['p14:window dir="vert"', 'window', 'vertical', 1500],
  ['p14:window', 'window', 'horizontal', 1500],
  ['p14:prism isContent="1" isInverted="1"', 'orbit', 'fromRight', 1600],
  ['p14:prism dir="u" isContent="1" isInverted="1"', 'orbit', 'fromBottom', 1600],
  ['p14:prism dir="r" isContent="1" isInverted="1"', 'orbit', 'fromLeft', 1600],
  ['p14:prism dir="d" isContent="1" isInverted="1"', 'orbit', 'fromTop', 1600],
  ['p14:flythrough', 'flyThrough', 'in', 800],
  ['p14:flythrough dir="out"', 'flyThrough', 'out', 800],
  ['p14:flythrough hasBounce="1"', 'flyThrough', 'inWithBounce', 900],
  ['p14:flythrough dir="out" hasBounce="1"', 'flyThrough', 'outWithBounce', 900],
]

const body = (inner: string) => `</p:cSld><p:clrMapOvr/>${inner}</p:sld>`
const attrsOf = (el: string) => [...el.matchAll(/(\w+)="([^"]*)"/g)].map((m) => `${m[1]}=${m[2]}`)

describe('the transitions of PowerPoint for Windows', () => {
  it('are all here, choice by choice in the order of its menu', () => {
    for (const kind of TRANSITION_KINDS) {
      if (kind === 'none') continue
      const rows = POWERPOINT.filter((r) => r[1] === kind)
      expect(rows.length, kind).toBeGreaterThan(0)
      expect(transitionVariantsOf(kind), kind).toEqual(rows.flatMap((r) => r[2] ?? []))
    }
  })

  it.each(POWERPOINT)('<%s/> is %s, %s', (element, kind, variant, ms) => {
    const file = body(`<p:transition p14:dur="${ms}"><${element}/></p:transition>`)
    expect(readSlideTransitionXml(file)).toBe(kind)
    expect(readSlideTransitionVariantXml(file)).toBe(variant)

    const out = patchSlideTransitionXml(body(''), kind, variant ?? undefined)
    // PowerPoint refuses a file that leaves off an attribute it writes for some of these
    const written = [...out.matchAll(/<(p\d*:(?!clrMapOvr)\w+)\b([^>]*)\/>/g)][0]!
    expect(written[1]).toBe(/^[\w:]+/.exec(element)![0])
    expect(attrsOf(written[2]!)).toEqual(expect.arrayContaining(attrsOf(element)))
    expect(readSlideTransitionDurationXml(out)).toBe(ms)
    // the exact time is written only where no speed stands for it
    expect(/ p14:dur=/.test(out)).toBe(![500, 750, 1000].includes(ms))
  })
})

describe('the time of a transition', () => {
  const at = (speed: string, element = '<p:fade/>') =>
    readSlideTransitionDurationXml(body(`<p:transition${speed}>${element}</p:transition>`))

  it('is what its speed stands for when the file gives no other, whatever the transition', () => {
    for (const element of ['<p:fade/>', '<p:push dir="u"/>', '<p14:vortex/>', '<p:cut/>']) {
      expect(at(' spd="slow"', element)).toBe(1000)
      expect(at(' spd="med"', element)).toBe(750)
      expect(at(' spd="fast"', element)).toBe(500)
      expect(at('', element)).toBe(500)
    }
    expect(at(' spd="slow"', '')).toBeNull()
  })

  it('goes with the choice, unless the slide has been given one of its own', () => {
    const zoom = patchSlideTransitionXml(body(''), 'zoom')
    expect(readSlideTransitionDurationXml(zoom)).toBe(900)
    const turned = patchSlideTransitionVariantXml(zoom, 'zoomAndRotate')
    expect(readSlideTransitionDurationXml(turned)).toBe(1500)
    expect(readSlideTransitionDurationXml(patchSlideTransitionVariantXml(turned, 'out'))).toBe(900)
    const own = patchSlideTransitionDurationXml(zoom, 3000)
    expect(readSlideTransitionDurationXml(patchSlideTransitionVariantXml(own, 'out'))).toBe(3000)
  })
})
