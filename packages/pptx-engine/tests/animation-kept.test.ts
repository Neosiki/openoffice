/** Effects with something on them that the writer here has no word for keep the bytes of their file. */
import { describe, it, expect } from 'vitest'
import {
  buildTimingXml,
  patchSlideTimingXml,
  readSlideTimingXml,
  type SlideAnimation,
} from '../src/index'
import { behaviorTimes, effectPar, unnumbered } from './anim-helpers'

const body = (timing: string): string => `</p:cSld>${timing}</p:sld>`
const read = (timing: string): SlideAnimation[] => readSlideTimingXml(body(timing))
const effect = (patch: Partial<SlideAnimation> = {}): SlideAnimation => ({
  spid: 2,
  effect: 'fade',
  trigger: 'onClick',
  durationMs: 500,
  delayMs: 0,
  ...patch,
})

describe('an effect a file has in its own way', () => {
  it.each<[string, (timing: string) => string]>([
    ['a way back', (t) => t.replace(/(presetSubtype="0")/, '$1 autoRev="1"')],
    ['an easing', (t) => t.replace(/(presetSubtype="0")/, '$1 accel="50000" decel="50000"')],
    ['a repeat', (t) => t.replace(/(presetSubtype="0")/, '$1 repeatCount="indefinite"')],
    ['another filter', (t) => t.replace('filter="fade"', 'filter="fade" prLst="opacity: 0.5"')],
    [
      'a wait of its own',
      (t) =>
        t.replace(
          'dur="500"/>',
          'dur="500"><p:stCondLst><p:cond delay="100"/></p:stCondLst></p:cTn>',
        ),
    ],
  ])('with %s is kept as it is', (_what, change) => {
    const file = change(buildTimingXml([effect()]))
    expect(file).not.toBe(buildTimingXml([effect()]))
    const [own] = read(file)
    expect(own!.effect).toBe('fade')
    expect(own!.presetXml).toBe(effectPar(file))
    // another effect joins the list, and this one is written as it was
    const more = patchSlideTimingXml(body(file), [own!, effect({ spid: 3, trigger: 'withPrev' })])
    expect(unnumbered(effectPar(more))).toBe(unnumbered(own!.presetXml!))
  })

  it('says how long it plays from the end of its last behaviour', () => {
    const late = buildTimingXml([effect()]).replace(
      'dur="500"/>',
      'dur="500"><p:stCondLst><p:cond delay="100"/></p:stCondLst></p:cTn>',
    )
    expect(read(late)[0]!.durationMs).toBe(600)
  })
})

describe('another length for an effect with bytes of its own', () => {
  // Bounce as PowerPoint for Windows writes it, and what it makes of it at 0.74 seconds
  const bounce = read(buildTimingXml([effect({ effect: 'bounce', durationMs: 2000 })]))[0]!
  const kept = { ...bounce, presetXml: effectPar(buildTimingXml([bounce])), durationMs: 740 }

  it('stretches every time in it, each rounded on its own', () => {
    const times = behaviorTimes(buildTimingXml([kept]))
    expect(times).toEqual([
      [0, 1],
      [0, 215],
      [0, 674],
      [0, 246],
      [246, 246],
      [490, 123],
      [613, 61],
      [241, 10],
      [250, 61],
      [485, 10],
      [495, 61],
      [608, 10],
      [617, 61],
      [669, 10],
      [679, 61],
    ])
  })

  it('leaves what shows the object at the start, and what hides it on the last millisecond', () => {
    const out = read(buildTimingXml([effect({ effect: 'fadeOut' })]))[0]!
    const exit = { ...out, presetXml: effectPar(buildTimingXml([out])), durationMs: 800 }
    expect(behaviorTimes(buildTimingXml([exit]))).toEqual([
      [0, 800],
      [799, 1],
    ])
    const slow = { ...kept, durationMs: 3200 }
    expect(behaviorTimes(buildTimingXml([slow]))[0]).toEqual([0, 1])
  })

  it('reads a preset back as itself at any length', () => {
    for (const durationMs of [370, 740, 1234, 3333])
      for (const kind of ['bounce', 'pulse', 'teeter', 'wave', 'drop'] as const) {
        const own = effect({ effect: kind, durationMs })
        expect(read(buildTimingXml([own])), `${kind} ${durationMs}`).toEqual([own])
      }
  })
})
