import { describe, it, expect } from 'vitest'
import {
  advanceSteps,
  animClassOf,
  animGalleryItem,
  animGalleryKind,
  animStateKey,
  buildSteps,
  computeMediaCommands,
  computeNodeStates,
  resolveAnimState,
  parsePartStateKey,
  retreatSteps,
  type NodeAnimState,
  type StepCursor,
} from '../src/renderer/animation-play'
import type { AnimationItem } from '../src/shared/ipc'

const item = (
  o: Partial<AnimationItem> & Pick<AnimationItem, 'sourceId' | 'effect'>,
): AnimationItem => ({
  targetName: 'Shape',
  trigger: 'onClick',
  durationMs: 500,
  delayMs: 0,
  ...o,
})

const W = 960
const H = 540
const box = { x: 100, y: 100, w: 200, h: 100 }

/** The state of a target of the default box, its effects worked out */
const at = (
  steps: ReturnType<typeof buildSteps>,
  played: number,
  ms: number | null,
  id = 'a',
): NodeAnimState => resolveAnimState(computeNodeStates(steps, played, ms).get(id)!, box, W, H)

describe('buildSteps', () => {
  it('groups onClick into new steps; withPrev/afterPrev join the current one', () => {
    const steps = buildSteps([
      item({ sourceId: 'a', effect: 'fade' }),
      item({ sourceId: 'b', effect: 'flyIn', trigger: 'withPrev', delayMs: 100 }),
      item({ sourceId: 'c', effect: 'wipe', trigger: 'afterPrev', delayMs: 50 }),
      item({ sourceId: 'a', effect: 'fadeOut' }),
    ])
    expect(steps).toHaveLength(2)
    expect(steps[0]!.auto).toBe(false)
    expect(steps[0]!.items.map((t) => [t.startMs, t.endMs])).toEqual([
      [0, 500], // a: onClick
      [100, 600], // b: withPrev = its block's start 0 + 100
      [650, 1150], // c: afterPrev = the end of all before it 600 + 50
    ])
    expect(steps[0]!.totalMs).toBe(1150)
    expect(steps[1]!.items).toHaveLength(1)
  })

  it('counts a With Previous delay from the start of its block, as PowerPoint does', () => {
    const steps = buildSteps([
      item({ sourceId: 'a', effect: 'fade', delayMs: 1000 }),
      item({ sourceId: 'b', effect: 'fade', trigger: 'withPrev' }),
      item({ sourceId: 'c', effect: 'fade', trigger: 'afterPrev', delayMs: 200 }),
      item({ sourceId: 'd', effect: 'fade', trigger: 'withPrev' }),
    ])
    expect(steps).toHaveLength(1)
    expect(steps[0]!.items.map((t) => t.startMs)).toEqual([1000, 0, 1700, 1500])
  })

  it('After Previous waits for the longest effect before it, not for the last one', () => {
    const steps = buildSteps([
      item({ sourceId: 'a', effect: 'fade', durationMs: 3000 }),
      item({ sourceId: 'b', effect: 'fade', trigger: 'withPrev' }),
      item({ sourceId: 'c', effect: 'fade', trigger: 'afterPrev' }),
    ])
    expect(steps[0]!.items[2]!.startMs).toBe(3000)
  })

  it('tells when the effects of a step are over from when a film in it is', () => {
    const [step] = buildSteps([
      item({ sourceId: 'v', effect: 'mediaPlay', durationMs: 1, spanMs: 17_000 }),
      item({ sourceId: 'a', effect: 'fade', trigger: 'withPrev' }),
    ])
    expect(step).toMatchObject({ totalMs: 17_000, effectsMs: 500 })
  })

  it('marks step 0 auto when the list starts with a non-click trigger', () => {
    const steps = buildSteps([item({ sourceId: 'a', effect: 'fade', trigger: 'withPrev' })])
    expect(steps[0]!.auto).toBe(true)
  })
})

describe('computeNodeStates', () => {
  const anims = [
    item({ sourceId: 'a', effect: 'fade' }), // step 0
    item({ sourceId: 'b', effect: 'grow' }), // step 1
    item({ sourceId: 'a', effect: 'flyOut' }), // step 2
  ]
  const steps = buildSteps(anims)

  it('hides entrance targets before they play; leaves others visible', () => {
    const st = computeNodeStates(steps, 0, null)
    expect(st.get('a')!.hidden).toBe(true) // first animation is entrance -> hidden initially
    expect(st.get('b')!.hidden).toBe(false) // first is emphasis -> visible initially
  })

  it('interpolates the active step and finalizes played steps', () => {
    // Step 0 half-played: a is fading in, at an even pace
    const mid = at(steps, 0, 250)
    expect(mid.hidden).toBe(false)
    expect(mid.opacity).toBeCloseTo(0.5)

    // Steps 0/1 finished: a normal, b stays scaled up at 1.5
    expect(at(steps, 2, null)).toMatchObject({ hidden: false, opacity: 1 })
    expect(at(steps, 2, null, 'b')).toMatchObject({ scaleX: 1.5, scaleY: 1.5 })

    // All finished: a has flown out and is hidden
    expect(computeNodeStates(steps, 3, null).get('a')!.hidden).toBe(true)
  })

  it('keeps pending items of the active step untouched until their start time', () => {
    const two = buildSteps([
      item({ sourceId: 'a', effect: 'fade' }),
      item({ sourceId: 'b', effect: 'fade', trigger: 'afterPrev' }),
    ])
    const st = computeNodeStates(two, 0, 100) // b doesn't start until 500ms
    expect(st.get('b')!.hidden).toBe(true)
  })
})

describe('a press in the show', () => {
  const steps = buildSteps([
    item({ sourceId: 'a', effect: 'fade' }),
    item({ sourceId: 'b', effect: 'fade' }),
  ])
  const start: StepCursor = { played: 0, startedAt: null, starts: [] }

  it('starts the next step, cuts a running one short, and lets go of the slide after the last', () => {
    const first = advanceSteps(start, steps, 1000)!
    expect(first).toMatchObject({ played: 0, startedAt: 1000 })
    // the first step still plays: it jumps to its end and the second one starts
    const second = advanceSteps(first, steps, 1200)!
    expect(second).toMatchObject({ played: 1, startedAt: 1200, starts: [1000] })
    // the last one still plays: the press only cuts it short
    const over = advanceSteps(second, steps, 1300)!
    expect(over).toMatchObject({ played: 2, startedAt: null })
    expect(advanceSteps(over, steps, 1301)).toBeNull()
  })

  it('moves on while nothing but a film is still playing', () => {
    const film = buildSteps([
      item({ sourceId: 'v', effect: 'mediaPlay', durationMs: 1, spanMs: 17_000 }),
    ])
    const playing = advanceSteps(start, film, 0)!
    expect(advanceSteps(playing, film, 2000)).toBeNull()
  })

  it('back undoes one step at a time, and lets go of the slide with none left', () => {
    const playing: StepCursor = { played: 1, startedAt: 500, starts: [100] }
    const undone = retreatSteps(playing)!
    expect(undone).toMatchObject({ played: 1, startedAt: null })
    const none = retreatSteps(undone)!
    expect(none).toEqual({ played: 0, startedAt: null, starts: [] })
    expect(retreatSteps(none)).toBeNull()
  })
})

describe('new effects (P2 additions)', () => {
  it('classifies the new effects', () => {
    expect(animClassOf('bounce')).toBe('entrance')
    expect(animClassOf('splitIn')).toBe('entrance')
    expect(animClassOf('teeter')).toBe('emphasis')
    expect(animClassOf('wipeOut')).toBe('exit')
    expect(animClassOf('motionPath')).toBe('path')
  })

  const filterOf = (effect: AnimationItem['effect'], direction?: AnimationItem['direction']) =>
    at(buildSteps([item({ sourceId: 'a', effect, ...(direction ? { direction } : {}) })]), 0, 250)
      .masks

  it('reveals a wipe from the edge it comes from, and with nothing over it once it is through', () => {
    // the filter names where it goes, the effect where it comes from
    expect(filterOf('wipe')).toEqual([{ filter: 'wipe(up)', t: 0.5, out: false }])
    // The engine models the wipe direction, so a presetSubtype-4 (top) wipe comes
    // back as effect 'wipe' + direction 'top'. Before this, that played bottom-up.
    expect(filterOf('wipe', 'top')).toEqual([{ filter: 'wipe(down)', t: 0.5, out: false }])
    expect(filterOf('wipeDown')).toEqual(filterOf('wipe', 'top'))
    // Split plays PowerPoint's own behaviours: the default closes in from left and right
    expect(filterOf('splitIn')![0]!.filter).toBe('barn(inVertical)')
    const steps = buildSteps([item({ sourceId: 'a', effect: 'wipeDown' })])
    expect(at(steps, 1, null)).toMatchObject({ hidden: false })
    expect(at(steps, 1, null).masks).toBeUndefined()
  })

  it('folds the Wipe Down gallery entry into wipe + top in both directions', () => {
    expect(animGalleryItem('wipeDown')).toEqual({ effect: 'wipe', direction: 'top' })
    expect(animGalleryItem('wipe')).toEqual({ effect: 'wipe' })
    expect(animGalleryKind({ effect: 'wipe', direction: 'top' })).toBe('wipeDown')
    expect(animGalleryKind({ effect: 'wipe' })).toBe('wipe')
    expect(animGalleryKind({ effect: 'wipe', direction: 'bottom' })).toBe('wipe')
    expect(animGalleryKind({ effect: 'wipeDown' })).toBe('wipeDown')
  })

  it('bounce starts above its place and settles in it', () => {
    const steps = buildSteps([item({ sourceId: 'a', effect: 'bounce', durationMs: 2000 })])
    const early = at(steps, 0, 50)
    expect(early.hidden).toBe(false)
    expect(early.dy).toBeLessThan(0)
    expect(at(steps, 1, null).dy).toBe(0)
  })

  it('teeter rocks around 0 and returns to rest; the exits hide at the end', () => {
    const teeter = buildSteps([item({ sourceId: 'a', effect: 'teeter', durationMs: 1000 })])
    expect(at(teeter, 0, 170).rotationDeg).not.toBe(0)
    expect(at(teeter, 1, null).rotationDeg).toBeCloseTo(0)
    for (const effect of ['shrink', 'wipeOut'] as const) {
      expect(at(buildSteps([item({ sourceId: 'a', effect })]), 1, null).hidden).toBe(true)
    }
  })
})

describe('the parts of a shape', () => {
  it('animStateKey separates the parts of a shape and round-trips through parse', () => {
    expect(animStateKey('el-1')).toBe('el-1')
    expect(animStateKey('el-1', 0)).not.toBe('el-1')
    expect(parsePartStateKey(animStateKey('el-1', 2))).toEqual({ sourceId: 'el-1', part: 2 })
    expect(parsePartStateKey(animStateKey('el-1', 'background'))).toEqual({
      sourceId: 'el-1',
      part: 'background',
    })
    expect(parsePartStateKey('el-1')).toBeNull()
  })

  it('same-shape paragraphs build/hide independently, one bullet per click', () => {
    const steps = buildSteps([
      item({ sourceId: 'a', effect: 'fade', paragraph: 0 }),
      item({ sourceId: 'a', effect: 'fade', paragraph: 1 }),
    ])
    expect(steps).toHaveLength(2)

    const k0 = animStateKey('a', 0)
    const k1 = animStateKey('a', 1)
    // Not played: both paragraphs hidden; the whole shape has no state
    const fresh = computeNodeStates(steps, 0, null)
    expect(fresh.get(k0)!.hidden).toBe(true)
    expect(fresh.get(k1)!.hidden).toBe(true)
    expect(fresh.has('a')).toBe(false)
    // After the first click: paragraph 0 visible, paragraph 1 still hidden
    const one = computeNodeStates(steps, 1, null)
    expect(one.get(k0)!.hidden).toBe(false)
    expect(one.get(k1)!.hidden).toBe(true)
    expect(computeNodeStates(steps, 2, null).get(k1)!.hidden).toBe(false)
  })

  it('the background of a shape comes in before its paragraphs, on its own', () => {
    const steps = buildSteps([
      item({ sourceId: 'a', effect: 'fade', background: true }),
      item({ sourceId: 'a', effect: 'fade', paragraph: 0 }),
    ])
    const one = computeNodeStates(steps, 1, null)
    expect(one.get(animStateKey('a', 'background'))!.hidden).toBe(false)
    expect(one.get(animStateKey('a', 0))!.hidden).toBe(true)
  })

  it('mixes paragraph and whole-shape animations without cross-talk', () => {
    const steps = buildSteps([
      item({ sourceId: 'a', effect: 'fade', paragraph: 0 }),
      item({ sourceId: 'a', effect: 'grow' }), // whole-shape emphasis
    ])
    expect(computeNodeStates(steps, 2, null).get(animStateKey('a', 0))!.hidden).toBe(false)
    expect(at(steps, 2, null).scaleX).toBeCloseTo(1.5)
  })
})

describe('motion paths', () => {
  const along = (motionPath: string | undefined, ms: number | null) => {
    const steps = buildSteps([
      item({
        sourceId: 'a',
        effect: 'motionPath',
        durationMs: 1000,
        ...(motionPath ? { motionPath } : {}),
      }),
    ])
    return at(steps, ms == null ? 1 : 0, ms)
  }

  it('follows straight lines at an even pace over their length, and closes Z back to the start', () => {
    const path = 'M 0 0 L 0.5 0 L 0.5 0.5 Z'
    // eased in and out: half the time is half the way, which is on the second side
    const mid = along(path, 500)
    expect(mid.dx).toBeGreaterThan(0)
    expect(mid.dy).toBeGreaterThan(0)
    const end = along(path, null)
    expect([end.dx, end.dy].map((v) => Math.round(v * 1e6))).toEqual([0, 0])
  })

  it('moves the node along the path and keeps it at the end point', () => {
    const steps = buildSteps([
      item({ sourceId: 'a', effect: 'motionPath', motionPath: 'M 0 0 L 0.5 0', durationMs: 1000 }),
    ])
    // Not played: the motion path target stays visible (not an entrance type)
    expect(computeNodeStates(steps, 0, null).get('a')!.hidden).toBe(false)
    expect(at(steps, 0, 500).dy).toBe(0)
    // eased in over the first half and out over the second, as PowerPoint writes a path of its own
    expect(at(steps, 0, 500).dx).toBeCloseTo(0.25 * W, 5)
    expect(at(steps, 0, 250).dx).toBeCloseTo(0.0625 * W, 5)
    expect(at(steps, 0, 750).dx).toBeCloseTo(0.4375 * W, 5)
    // When finished, it rests at the path end (0.5 × canvas width)
    expect(at(steps, 1, null).dx).toBeCloseTo(0.5 * W, 5)
  })

  it('a path that starts away from the node, as a reversed one does, starts the node there and ends where it sits', () => {
    expect(along('M 0.25 0 L 0 0', 0.001).dx).toBeCloseTo(0.25 * W, 2)
    expect(along('M 0.25 0 L 0 0', null).dx).toBeCloseTo(0, 5)
  })

  it('an effect that names no path takes the default one', () => {
    expect(along(undefined, null).dx).toBeCloseTo(0.25 * W, 5)
  })
})

describe('media commands', () => {
  const play = item({ sourceId: 'v', effect: 'mediaPlay', durationMs: 0 })
  const fade = item({ sourceId: 't', effect: 'fade' })

  it('media items take a step but leave no visual state', () => {
    const steps = buildSteps([play, fade])
    expect(steps).toHaveLength(2)
    const states = computeNodeStates(steps, 0, null)
    expect(states.has('v')).toBe(false)
    expect(states.get('t')!.hidden).toBe(true)
    expect(animClassOf('mediaPause')).toBe('media')
  })

  it('fires commands of played steps in order and the current step by time', () => {
    const stop = item({ sourceId: 'v', effect: 'mediaStop', trigger: 'withPrev', delayMs: 300 })
    const steps = buildSteps([play, fade, stop])
    expect(computeMediaCommands(steps, 0, null)).toEqual([])
    expect(computeMediaCommands(steps, 0, 1)).toEqual([{ sourceId: 'v', effect: 'mediaPlay' }])
    expect(computeMediaCommands(steps, 1, null)).toEqual([{ sourceId: 'v', effect: 'mediaPlay' }])
    // Second step: the fade is running but the stop (delay 300) has not started
    expect(computeMediaCommands(steps, 1, 100)).toHaveLength(1)
    expect(computeMediaCommands(steps, 1, 301).map((c) => c.effect)).toEqual([
      'mediaPlay',
      'mediaStop',
    ])
    expect(computeMediaCommands(steps, 2, null)).toHaveLength(2)
  })

  it('an auto first step fires its media command on page entry', () => {
    const auto = item({ sourceId: 'v', effect: 'mediaPlay', trigger: 'withPrev', durationMs: 0 })
    const steps = buildSteps([auto])
    expect(steps[0]!.auto).toBe(true)
    expect(computeMediaCommands(steps, 1, null)).toEqual([{ sourceId: 'v', effect: 'mediaPlay' }])
  })
})
