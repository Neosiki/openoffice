/**
 * When effects play. The blocks here are the ones PowerPoint for Windows wrote for the same
 * effects: each block of a click has a start, and an effect in it only its own delay.
 */
import { describe, it, expect } from 'vitest'
import { dropMediaEffects } from '../src/animation'
import { parseSlide } from '../src/parse'
import {
  animationTimes,
  getSlideAnimations,
  pruneTimingForSpids,
  readSlideTimingXml,
  setSlideAnimations,
  type AnimTrigger,
  type SlideAnimation,
} from '../src/index'

const FILL = '<a:solidFill><a:srgbClr val="4472C4"/></a:solidFill>'
const sp = (id: number, paragraphs: string[]): string =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="S${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
  '<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1000" cy="600"/></a:xfrm>' +
  `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${FILL}</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/>` +
  `${paragraphs.map((t) => `<a:p><a:r><a:rPr lang="en-US"/><a:t>${t}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp>`
const slideOf = (text: string[] = ['A word one'], timing = '') =>
  parseSlide({
    path: 'ppt/slides/slide1.xml',
    slideXml:
      '<?xml version="1.0"?><p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree><p:nvGrpSpPr/><p:grpSpPr/>' +
      `${[2, 3, 4, 5, 6, 7, 8].map((id) => sp(id, text)).join('')}</p:spTree></p:cSld>${timing}</p:sld>`,
    ctx: {},
  })

const TRIGGER: Record<string, AnimTrigger> = {
  click: 'onClick',
  with: 'withPrev',
  after: 'afterPrev',
}
let next = 2
const fade = (
  trigger: 'click' | 'with' | 'after',
  durationMs: number,
  delayMs = 0,
  more: Partial<SlideAnimation> = {},
): SlideAnimation => ({
  spid: next++,
  effect: 'fade',
  trigger: TRIGGER[trigger]!,
  durationMs,
  delayMs,
  ...more,
})
const appear = (trigger: 'click' | 'with' | 'after', delayMs = 0): SlideAnimation =>
  fade(trigger, 0, delayMs, { effect: 'appear' })

/** The timing written for a list, as [start, own delays] of every block of every step */
function blocksOf(anims: SlideAnimation[], text?: string[]): Array<Array<[number, number[]]>> {
  const slide = slideOf(text)
  setSlideAnimations(slide, anims)
  return readBlocks(slide.bodySuffix)
}
function readBlocks(body: string): Array<Array<[number, number[]]>> {
  const steps: Array<Array<[number, number[]]>> = []
  // a step waits for a click or for the slide, a block for its time, and both hold effects
  const node =
    /<p:cTn id="\d+"([^>]*)><p:stCondLst><p:cond delay="(\w+)"\/>.*?<\/p:stCondLst>(<p:childTnLst><p:par>)?/g
  for (const [, attrs, delay, holds] of body.matchAll(node)) {
    if (attrs!.includes('presetClass')) steps.at(-1)!.at(-1)![1].push(Number(delay))
    else if (holds && delay === 'indefinite') steps.push([])
    else if (holds) steps.at(-1)!.push([Number(delay), []])
  }
  return steps
}
/** An effect as a file has it with a repeat, a rewind or a text build on its node */
const kept = (a: SlideAnimation, head: string, build = ''): SlideAnimation => {
  const slide = slideOf()
  setSlideAnimations(slide, [a])
  slide.bodySuffix = slide.bodySuffix
    .replace(/(presetSubtype="\d+")/, `$1 ${head}`)
    .replace(/(nodeType="\w+Effect"><p:stCondLst>.*?<\/p:stCondLst>)/, `$1${build}`)
  return { ...getSlideAnimations(slide)[0]!, trigger: a.trigger }
}
const LETTERS = '<p:iterate type="lt"><p:tmPct val="10000"/></p:iterate>'
const WORDS = '<p:iterate type="wd"><p:tmPct val="10000"/></p:iterate>'

describe('the blocks of a click', () => {
  it('start one after another: each when the longest of the one before is over', () => {
    next = 2
    expect(
      blocksOf([
        fade('click', 2000),
        fade('with', 500),
        fade('after', 1000),
        fade('after', 500, 300),
        fade('with', 250, 200),
        fade('after', 1000),
        fade('click', 1000),
      ]),
    ).toEqual([
      [
        [0, [0, 0]],
        [2000, [0]],
        [3000, [300, 200]],
        [3800, [0]],
      ],
      [[0, [0]]],
    ])
  })

  it('count a delay from their own start, not from the effect before', () => {
    next = 2
    expect(
      blocksOf([
        fade('click', 1000, 1000),
        fade('with', 1000),
        fade('with', 500, 250),
        fade('after', 1000),
      ]),
    ).toEqual([
      [
        [0, [1000, 0, 250]],
        [2000, [0]],
      ],
    ])
  })

  it('start with the slide before the first click, whatever the first effect waits for', () => {
    next = 2
    const after = [fade('after', 1000, 750), fade('after', 1000), fade('click', 1000, 400)]
    expect(blocksOf(after)).toEqual([
      [
        [0, [750]],
        [1750, [0]],
      ],
      [[0, [400]]],
    ])
    next = 2
    expect(
      blocksOf([fade('with', 1000), fade('with', 2000, 500), fade('after', 1000, 750)]),
    ).toEqual([
      [
        [0, [0, 500]],
        [2500, [750]],
      ],
    ])
  })

  it('are said to start with the slide the way PowerPoint says it', () => {
    next = 2
    const slide = slideOf()
    setSlideAnimations(slide, [fade('after', 1000)])
    expect(slide.bodySuffix).toContain(
      '<p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond></p:stCondLst>' +
        '<p:childTnLst><p:par><p:cTn id="4" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst>' +
        '<p:childTnLst><p:par><p:cTn id="5" presetID="10"',
    )
  })

  it('take no time for what only appears', () => {
    next = 2
    expect(
      blocksOf([
        appear('click'),
        appear('after', 500),
        appear('after', 500),
        fade('with', 500),
        fade('after', 500),
      ]),
    ).toEqual([
      [
        [0, [0]],
        [0, [500]],
        [500, [500, 0]],
        [1000, [0]],
      ],
    ])
  })

  it('take in the repeats of an effect, and its way back', () => {
    const after = (first: SlideAnimation): number => {
      const [[, second]] = blocksOf([first, fade('after', 1000)]) as [Array<[number, number[]]>]
      return second![0]
    }
    next = 2
    expect(after(kept(fade('click', 1000), 'repeatCount="3000"'))).toBe(3000)
    expect(after(kept(fade('click', 1000), 'autoRev="1"'))).toBe(2000)
    expect(after(kept(fade('click', 1000), 'repeatCount="2000" autoRev="1"'))).toBe(4000)
    // without an end, what follows waits for one pass
    expect(after(kept(fade('click', 1000), 'repeatCount="indefinite"'))).toBe(1000)
  })
})

describe('an effect that comes in by letter or by word', () => {
  const after = (text: string[], first: SlideAnimation): number => {
    const [[, second]] = blocksOf([first, fade('after', 500)], text) as [Array<[number, number[]]>]
    return second![0]
  }
  it.each<[string[], string, string, number, number]>([
    [['abcdefgh'], LETTERS, '', 0, 1700],
    [['abcdefgh'], LETTERS, 'repeatCount="2000"', 500, 3900],
    [['abcdefgh'], LETTERS, 'autoRev="1"', 0, 3400],
    [['abcdefgh'], LETTERS, 'repeatCount="2000" autoRev="1"', 0, 6800],
    [['ab cd', '', 'ef gh'], LETTERS, '', 0, 1700],
    [['ab cd', '', 'ef gh'], WORDS, '', 0, 1300],
    [['a'], LETTERS, '', 0, 1000],
    [[''], LETTERS, '', 0, 1000],
  ])('%j %s %s is over at %i + %i', (text, build, head, delay, end) => {
    next = 2
    expect(after(text, kept(fade('click', 1000, delay), head, build))).toBe(end)
  })

  it('takes a wait for every letter when it only sets a state', () => {
    next = 2
    const bold = (): SlideAnimation => fade('click', 0, 0, { effect: 'boldReveal' })
    expect(after(['abcdefgh'], bold())).toBe(200)
    expect(after(['a'], bold())).toBe(25)
  })

  it('takes a wait between two letters, and a millisecond, when it only appears', () => {
    next = 2
    const by = (type: string): SlideAnimation =>
      kept(appear('click'), '', `<p:iterate type="${type}"><p:tmAbs val="500"/></p:iterate>`)
    expect(after(['abcdefgh'], by('lt'))).toBe(3501)
    expect(after(['ab cd ef'], by('wd'))).toBe(1001)
    expect(after(['abcdefgh'], by('wd'))).toBe(0)
  })
})

describe('the times of a list', () => {
  it('are when each effect starts, from the click, and how long it plays', () => {
    next = 2
    const slide = slideOf(['abcdefgh'])
    const list = [
      kept(fade('click', 1000, 100), 'repeatCount="2000"', LETTERS),
      fade('with', 500),
      fade('after', 1000, 300),
      fade('click', 500, 20),
      { ...fade('click', 700), triggerSpid: 2 },
      { ...fade('after', 700, 50), triggerSpid: 2 },
    ]
    expect(animationTimes(slide, list)).toEqual([
      { startMs: 100, spanMs: 3400 },
      { startMs: 0, spanMs: 500 },
      { startMs: 3800, spanMs: 1000 },
      { startMs: 20, spanMs: 500 },
      { startMs: 0, spanMs: 700 },
      { startMs: 750, spanMs: 700 },
    ])
  })
})

describe('taking a shape off a slide', () => {
  const left = (list: SlideAnimation[], gone: number[]) => {
    const slide = slideOf()
    setSlideAnimations(slide, list)
    expect(pruneTimingForSpids(slide, new Set(gone))).toBe(true)
    return { slide, blocks: readBlocks(slide.bodySuffix) }
  }

  it('lets what followed its effect close up', () => {
    next = 2
    const list = [fade('click', 1000), fade('after', 2000), fade('after', 500, 100)]
    expect(left(list, [3]).blocks).toEqual([
      [
        [0, [0]],
        [1000, [100]],
      ],
    ])
  })

  it('leaves an effect that played with its own to the one before', () => {
    next = 2
    const list = [fade('click', 1000), fade('after', 2000), fade('with', 500, 100)]
    expect(left(list, [3]).blocks).toEqual([[[0, [0, 100]]]])
    next = 2
    const clicks = [fade('click', 1000), fade('click', 2000), fade('with', 500, 100)]
    expect(left(clicks, [3]).blocks).toEqual([[[0, [0, 100]]]])
  })

  it('keeps every number of the rest where nothing followed', () => {
    next = 2
    const list = [fade('click', 1000), fade('click', 2000), fade('click', 500)]
    const { slide } = left(list, [4])
    const whole = slideOf()
    setSlideAnimations(whole, list)
    expect(whole.bodySuffix).toContain(
      /<p:cTn id="8".*?spid="3".*?<\/p:par>/.exec(slide.bodySuffix)![0],
    )
    expect(readBlocks(slide.bodySuffix)).toEqual([[[0, [0]]], [[0, [0]]]])
  })

  it('closes up after a video that leaves for a group too', () => {
    next = 2
    const list = [
      fade('click', 1000),
      fade('after', 0, 0, { effect: 'mediaPlay', mediaKind: 'video' }),
      fade('after', 500),
    ]
    const slide = slideOf()
    setSlideAnimations(slide, list)
    dropMediaEffects(slide, new Set([3]))
    expect(readBlocks(slide.bodySuffix)).toEqual([
      [
        [0, [0]],
        [1000, [0]],
      ],
    ])
  })
})

describe('reading when effects play', () => {
  it('gives the delays that were set', () => {
    next = 2
    const slide = slideOf()
    const list = [
      fade('click', 2000),
      fade('with', 500, 100),
      fade('after', 1000, 300),
      fade('with', 500, 50),
      fade('click', 500, 20),
    ]
    setSlideAnimations(slide, list)
    expect(getSlideAnimations(slide)).toEqual(list)
  })

  /** One block for the whole step, with times from the click: the files this app saved before */
  const legacy = (effects: Array<[string, number, number]>): string =>
    '<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>' +
    '<p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>' +
    '<p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst>' +
    '<p:par><p:cTn id="4" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>' +
    effects
      .map(([node, start, dur], i) => {
        const spid = i + 2
        const at = `<p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl>`
        return (
          `<p:par><p:cTn id="${10 * spid}" presetID="10" presetClass="entr" presetSubtype="0" fill="hold" grpId="0" nodeType="${node}Effect">` +
          `<p:stCondLst><p:cond delay="${start}"/></p:stCondLst><p:childTnLst><p:set><p:cBhvr>` +
          `<p:cTn id="${10 * spid + 1}" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn>${at}` +
          '<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set>' +
          `<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="${10 * spid + 2}" dur="${dur}"/>${at}</p:cBhvr></p:animEffect>` +
          '</p:childTnLst></p:cTn></p:par>'
        )
      })
      .join('') +
    '</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn>' +
    '<p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>' +
    '<p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq>' +
    '</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>'

  it('counts on from the effect before in a file with one block for the whole click', () => {
    const list = readSlideTimingXml(
      `</p:cSld>${legacy([
        ['click', 0, 1000],
        ['after', 1300, 500],
        ['with', 1500, 500],
        ['after', 2000, 500],
      ])}</p:sld>`,
    )
    expect(list.map((a) => [a.trigger, a.delayMs])).toEqual([
      ['onClick', 0],
      ['afterPrev', 300],
      ['withPrev', 500],
      ['afterPrev', 0],
    ])
  })

  it('writes such a file again in blocks, once anything in it changes', () => {
    const slide = slideOf(
      undefined,
      legacy([
        ['click', 0, 1000],
        ['after', 1300, 500],
      ]),
    )
    const list = getSlideAnimations(slide)
    const before = slide.bodySuffix
    setSlideAnimations(slide, list)
    expect(slide.bodySuffix).toBe(before)
    // the last effect alone changes: its delay is written in the place it now has
    setSlideAnimations(slide, [list[0]!, { ...list[1]!, delayMs: 400 }])
    expect(readBlocks(slide.bodySuffix)).toEqual([
      [
        [0, [0]],
        [1000, [400]],
      ],
    ])
  })
})
