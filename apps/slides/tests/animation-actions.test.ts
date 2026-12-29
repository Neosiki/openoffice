/**
 * What the Animations tab and the pane do to a slide's list of effects. The rules are those of
 * PowerPoint for Windows, taken down from what it wrote after the same picks.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  activeAnimRows,
  addAnimation,
  animPaneLines,
  animSequenceOf,
  applyAnimation,
  applyDrawnMotionPath,
  applyMotionPath,
  canMoveAnimations,
  canSequence,
  deleteAnimations,
  endHoverPreview,
  galleryEffectOf,
  hoverPreviewAnimation,
  mixedAnimTiming,
  moveAnimations,
  patchAnimTiming,
  pickAnimLine,
  pickAnimRows,
  setAnimMotionPath,
  setAnimPathLocked,
  setAnimSequence,
  setAnimTrigger,
  shownAnimSequence,
} from '../src/renderer/animation-actions'
import type { ActionCtx } from '../src/renderer/action-context'
import type { AnimationItem, SetAnimationsOp } from '../src/shared/ipc'

const item = (patch: Partial<AnimationItem> = {}): AnimationItem => ({
  sourceId: 'box',
  targetName: 'Box',
  effect: 'fade',
  trigger: 'onClick',
  durationMs: 500,
  delayMs: 0,
  ...patch,
})

const lines = (...texts: string[]) => texts.map((text) => ({ runs: text ? [{ text }] : [] }))
/** What the renderer gives a shape that draws no fill */
const fill = { kind: 'none' }
/** A body placeholder with an empty paragraph, a title, a text box, a filled shape with text, a picture and a group */
const nodes = [
  {
    sourceId: 'body',
    type: 'text',
    placeholder: 'body',
    fill,
    text: { lines: lines('a', '', 'c') },
  },
  { sourceId: 'title', type: 'text', placeholder: 'title', fill, text: { lines: lines('T') } },
  { sourceId: 'box', type: 'text', fill, text: { lines: lines('x', 'y') } },
  {
    sourceId: 'card',
    type: 'shape',
    fill: { kind: 'solid', color: '#fff' },
    text: { lines: lines('x', 'y') },
  },
  { sourceId: 'pic', type: 'picture' },
  { sourceId: 'group', type: 'group', children: [{ sourceId: 'member', type: 'shape' }] },
]

const api = {
  setAnimations: vi.fn<(op: SetAnimationsOp) => Promise<boolean>>(),
  getAnimations: vi.fn<() => Promise<AnimationItem[]>>(),
  previewAnimations: vi.fn<(op: SetAnimationsOp) => Promise<AnimationItem[]>>(),
}
beforeEach(() => {
  // the main process hands back what it was given
  api.setAnimations.mockReset().mockImplementation(async (op) => {
    api.getAnimations.mockResolvedValue(op.items.map((a) => ({ ...a, targetName: a.sourceId })))
    return true
  })
  api.getAnimations.mockReset().mockResolvedValue([])
  api.previewAnimations
    .mockReset()
    .mockImplementation(async (op) => op.items.map((a) => ({ ...a, targetName: '' })))
  vi.stubGlobal('window', { slidesApi: api })
})

/** The slide with those effects on it, and what is picked: objects on the slide, rows in the pane */
function on(animations: AnimationItem[], selectedIds: string[], rows: number[] = []) {
  const state = { selAnims: rows, hover: null as { items: AnimationItem[] } | null }
  const ctx = {
    slides: [{ nodes }],
    current: 0,
    animations,
    selectedIds,
    autoPreview: true,
    get selAnims() {
      return state.selAnims
    },
    setSelAnims: vi.fn((next: number[] | ((sel: number[]) => number[])) => {
      state.selAnims = typeof next === 'function' ? next(state.selAnims) : next
    }),
    setHoverAnim: vi.fn((next: unknown) => {
      state.hover = (typeof next === 'function' ? next(state.hover) : next) as typeof state.hover
    }),
    setAnimations: vi.fn(),
    setDirty: vi.fn(),
    setStatus: vi.fn(),
  }
  return { ctx: ctx as unknown as ActionCtx, state }
}
/** The list as it was written last, each step in short: object, effect, part, how it starts */
const written = () => api.setAnimations.mock.calls.at(-1)![0].items as AnimationItem[]
const steps = (list: AnimationItem[]) =>
  list.map((a) =>
    [a.sourceId, a.effect, a.background ? 'bg' : (a.paragraph ?? 'whole'), a.trigger].join(' '),
  )
const settle = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

describe('picking an effect in the gallery', () => {
  it('goes on a body placeholder paragraph by paragraph, an empty one left out', () => {
    applyAnimation(on([], ['body']).ctx, 'wipe')
    expect(steps(written())).toEqual(['body wipe 0 onClick', 'body wipe 2 onClick'])
  })

  it('goes on a title, a text box, a filled shape and a picture as one object', () => {
    for (const id of ['title', 'box', 'card', 'pic']) {
      applyAnimation(on([], [id]).ctx, 'wipe')
      expect(steps(written())).toEqual([`${id} wipe whole onClick`])
    }
  })

  it('takes the place of every effect the object has, with a timing of its own', () => {
    const page = [
      item({ sourceId: 'pic' }),
      item({ effect: 'flyIn', trigger: 'afterPrev', durationMs: 3000, delayMs: 250 }),
      item({ sourceId: 'pic', effect: 'spin' }),
      item({ effect: 'spin' }),
    ]
    applyAnimation(on(page, ['box']).ctx, 'growTurn')
    expect(steps(written())).toEqual([
      'pic fade whole onClick',
      'box growTurn whole onClick',
      'pic spin whole onClick',
    ])
    expect(written()[1]).toMatchObject({ durationMs: 1000, delayMs: 0 })
  })

  it('leaves what the file wrote for the old effect behind, and keeps the trigger it is on', () => {
    const old = item({ variant: 'box', direction: 'left', presetXml: '<p:par/>', triggerId: 'pic' })
    applyAnimation(on([old], ['box']).ctx, 'zoom')
    expect(written()).toEqual([
      expect.not.objectContaining({ presetXml: expect.anything(), direction: expect.anything() }),
    ])
    expect(written()[0]).toMatchObject({ effect: 'zoom', triggerId: 'pic' })
    expect(written()[0]).not.toHaveProperty('variant')
  })

  it('keeps how the old one was laid out over the paragraphs', () => {
    const old = [item({ paragraph: 0 }), item({ paragraph: 1, trigger: 'withPrev' })]
    applyAnimation(on(old, ['box']).ctx, 'zoom')
    expect(steps(written())).toEqual(['box zoom 0 onClick', 'box zoom 1 withPrev'])
  })

  it('on several objects waits for one click: the first starts on it and the others with it', () => {
    const page = [item({ sourceId: 'pic' })]
    applyAnimation(on(page, ['title', 'pic', 'body']).ctx, 'fade')
    expect(steps(written())).toEqual([
      'pic fade whole onClick',
      'title fade whole withPrev',
      'body fade 0 withPrev',
      'body fade 2 withPrev',
    ])
  })

  it('goes on the group a picked member is in', () => {
    applyAnimation(on([], ['member']).ctx, 'fade')
    expect(steps(written())).toEqual(['group fade whole onClick'])
  })

  it('with rows picked in the pane changes those alone, and leaves them picked', async () => {
    const page = [item(), item({ effect: 'spin' }), item({ sourceId: 'pic', effect: 'wipe' })]
    const { ctx, state } = on(page, [], [1, 2])
    applyAnimation(ctx, 'grow')
    expect(steps(written())).toEqual([
      'box fade whole onClick',
      'box grow whole onClick',
      'pic grow whole withPrev',
    ])
    await settle()
    expect(state.selAnims).toEqual([1, 2])
  })

  it('None takes the effects in hand away', () => {
    const page = [item(), item({ sourceId: 'pic' }), item({ effect: 'spin' })]
    applyAnimation(on(page, ['box']).ctx, 'none')
    expect(steps(written())).toEqual(['pic fade whole onClick'])
    applyAnimation(on(page, ['box'], [2]).ctx, 'none')
    expect(steps(written())).toEqual(['box fade whole onClick', 'pic fade whole onClick'])
  })

  it('a motion path is picked the same way, as the preset it is', () => {
    applyMotionPath(on([item()], ['box']).ctx, 'M 0 0 L 0.25 0 E')
    expect(written()).toHaveLength(1)
    expect(written()[0]).toMatchObject({
      effect: 'motionPath',
      motionPath: 'M 0 0 L 0.25 0 E',
      durationMs: 2000,
    })
  })
})

describe('Add Animation', () => {
  it('puts another effect after all the others, and picks its row', async () => {
    const page = [item({ sourceId: 'pic' }), item({ effect: 'spin' })]
    const { ctx, state } = on(page, ['pic'])
    addAnimation(ctx, 'pulse')
    expect(steps(written())).toEqual([
      'pic fade whole onClick',
      'box spin whole onClick',
      'pic pulse whole onClick',
    ])
    await settle()
    expect(state.selAnims).toEqual([2])
  })

  it('on a body placeholder with none goes paragraph by paragraph; a second one is on the whole', () => {
    addAnimation(on([], ['body']).ctx, 'fade')
    expect(steps(written())).toEqual(['body fade 0 onClick', 'body fade 2 onClick'])
    addAnimation(on([item({ sourceId: 'body' })], ['body']).ctx, 'spin')
    expect(steps(written()).at(-1)).toBe('body spin whole onClick')
  })
})

describe('Effect Options > Sequence', () => {
  it('lays the effect out again in its place: the first step starts as it did, all with its length', () => {
    const page = [
      item({ sourceId: 'pic' }),
      item({ effect: 'wipe', trigger: 'afterPrev', durationMs: 1200, delayMs: 300 }),
      item({ sourceId: 'pic', effect: 'spin' }),
    ]
    setAnimSequence(on(page, ['box']).ctx, 'byParagraph')
    expect(steps(written())).toEqual([
      'pic fade whole onClick',
      'box wipe 0 afterPrev',
      'box wipe 1 onClick',
      'pic spin whole onClick',
    ])
    expect(written()[2]).toMatchObject({ durationMs: 1200, delayMs: 300 })
    setAnimSequence(on(page, ['box']).ctx, 'allAtOnce')
    expect(steps(written()).slice(1, 3)).toEqual(['box wipe 0 afterPrev', 'box wipe 1 withPrev'])
  })

  it('a shape with a fill brings that in before its text', () => {
    setAnimSequence(on([item({ sourceId: 'card' })], ['card']).ctx, 'byParagraph')
    expect(steps(written())).toEqual([
      'card fade bg onClick',
      'card fade 0 onClick',
      'card fade 1 onClick',
    ])
  })

  it('folds the steps back into one, and writes nothing for an effect already laid out that way', () => {
    const page = [item({ background: true }), item({ paragraph: 0 }), item({ paragraph: 1 })]
    setAnimSequence(on(page, ['box']).ctx, 'asOne')
    expect(steps(written())).toEqual(['box fade whole onClick'])
    api.setAnimations.mockClear()
    setAnimSequence(on([item({ presetXml: '<p:par/>' })], ['box']).ctx, 'asOne')
    expect(api.setAnimations).not.toHaveBeenCalled()
  })

  it('is read back from the steps, and offered only for what holds text', () => {
    expect(animSequenceOf([item()])).toBe('asOne')
    expect(animSequenceOf([item({ paragraph: 0 }), item({ paragraph: 1 })])).toBe('byParagraph')
    const together = [item({ paragraph: 0 }), item({ paragraph: 1, trigger: 'withPrev' })]
    expect(animSequenceOf(together)).toBe('allAtOnce')
    expect(shownAnimSequence(together, [1])).toBe('allAtOnce')
    expect(shownAnimSequence([item(), ...together], [0, 1])).toBeNull()
    const { ctx } = on([], [])
    expect(canSequence(ctx, [item()], [0])).toBe(true)
    expect(canSequence(ctx, [item(), item({ sourceId: 'pic' })], [0, 1])).toBe(false)
    expect(canSequence(ctx, [], [])).toBe(false)
  })
})

describe('the timing of the effects in hand', () => {
  const page = [
    item({ background: true }),
    item({ paragraph: 0 }),
    item({ paragraph: 1 }),
    item({ sourceId: 'pic', effect: 'spin', durationMs: 2000 }),
  ]

  it('the rows picked in the pane, else every one of the objects picked on the slide', () => {
    expect(activeAnimRows(on(page, ['box']).ctx)).toEqual([0, 1, 2])
    expect(activeAnimRows(on(page, ['box'], [3]).ctx)).toEqual([3])
    // a row left past the end by an undo is none
    expect(activeAnimRows(on(page, ['pic'], [9]).ctx)).toEqual([3])
  })

  it('a length goes to every step; how it starts to the first, unless one step is picked alone', () => {
    patchAnimTiming(on(page, ['box']).ctx, { durationMs: 900, trigger: 'afterPrev' })
    expect(written().map((a) => [a.trigger, a.durationMs])).toEqual([
      ['afterPrev', 900],
      ['onClick', 900],
      ['onClick', 900],
      ['onClick', 2000],
    ])
    patchAnimTiming(on(page, [], [1]).ctx, { trigger: 'withPrev' })
    expect(written().map((a) => a.trigger)).toEqual(['onClick', 'withPrev', 'onClick', 'onClick'])
  })

  it('leaves what the file wrote where only the timing changes, and writes nothing for no change', () => {
    const kept = [item({ presetXml: '<p:par/>' })]
    patchAnimTiming(on(kept, ['box']).ctx, { durationMs: 900 })
    expect(written()[0]).toMatchObject({ presetXml: '<p:par/>', durationMs: 900 })
    api.setAnimations.mockClear()
    patchAnimTiming(on(kept, ['box']).ctx, { durationMs: 500 })
    expect(api.setAnimations).not.toHaveBeenCalled()
  })

  it('shows a value only where they agree', () => {
    expect(mixedAnimTiming(page, [0, 1, 2])).toEqual({
      trigger: false,
      durationMs: false,
      delayMs: false,
      triggerId: false,
    })
    expect(mixedAnimTiming(page, [2, 3])).toMatchObject({ durationMs: true, trigger: false })
    expect(galleryEffectOf(page, [0, 1, 2])).toBe('fade')
    expect(galleryEffectOf(page, [2, 3])).toBeNull()
    expect(galleryEffectOf(page, [])).toBeNull()
  })

  it('a trigger takes the whole effect along, and the picked rows stay picked where the list has them', async () => {
    const { ctx, state } = on(page, [], [1])
    api.setAnimations.mockImplementation(async (op) => {
      // read back, the slide's own sequence comes first
      const sorted = [...op.items].sort((a, b) => +!!a.triggerId - +!!b.triggerId)
      api.getAnimations.mockResolvedValue(sorted.map((a) => ({ ...a, targetName: '' })))
      return true
    })
    setAnimTrigger(ctx, 'title')
    expect(written().map((a) => a.triggerId ?? null)).toEqual(['title', 'title', 'title', null])
    await settle()
    expect(state.selAnims).toEqual([2])
    setAnimTrigger(on([item({ triggerId: 'title', triggerName: 'Title' })], ['box']).ctx, null)
    expect(written()[0]).not.toHaveProperty('triggerId')
  })
})

describe('the path of a path effect', () => {
  const path = item({ effect: 'motionPath', motionPath: 'M 0 0 L 0.25 0', durationMs: 2000 })

  it('drawn on the slide is added to what is picked, or takes the place of a picked effect', () => {
    applyDrawnMotionPath(on([item()], ['box', 'pic']).ctx, {
      box: 'M 0 0 L 1 0',
      pic: 'M 0 0 L 0 1',
    })
    expect(written().map((a) => [a.sourceId, a.motionPath ?? null, a.trigger])).toEqual([
      ['box', null, 'onClick'],
      ['box', 'M 0 0 L 1 0', 'onClick'],
      ['pic', 'M 0 0 L 0 1', 'withPrev'],
    ])
    const page = [item({ trigger: 'afterPrev' }), item({ sourceId: 'pic' })]
    applyDrawnMotionPath(on(page, [], [0]).ctx, { box: 'M 0 0 L 1 0' })
    expect(written().map((a) => [a.effect, a.trigger])).toEqual([
      ['motionPath', 'afterPrev'],
      ['fade', 'onClick'],
    ])
  })

  it('is changed for every path effect in hand, and for nothing else', () => {
    const { ctx } = on([path, item({ sourceId: 'pic' })], ['box', 'pic'])
    setAnimMotionPath(ctx, 'M 0 0 L 0.1 0.1')
    expect(written().map((a) => a.motionPath ?? null)).toEqual(['M 0 0 L 0.1 0.1', null])
    setAnimPathLocked(ctx, true)
    expect(written().map((a) => a.pathLocked ?? false)).toEqual([true, false])
  })
})

describe('the order of the effects', () => {
  const kinds = (list: AnimationItem[]) => list.map((a) => a.sourceId + (a.paragraph ?? ''))
  const page = [
    item({ sourceId: 'pic' }),
    item({ paragraph: 0 }),
    item({ paragraph: 1 }),
    item({ sourceId: 'title' }),
    item({ sourceId: 'card', triggerId: 'pic' }),
  ]

  it('an effect laid out by paragraph moves whole, and is passed whole', () => {
    const { ctx, state } = on(page, [], [1])
    moveAnimations(ctx, [1], -1)
    expect(kinds(written())).toEqual(['box0', 'box1', 'pic', 'title', 'card'])
    expect(state.selAnims).toEqual([0])
    moveAnimations(on(page, [], [0]).ctx, [0], 1)
    expect(kinds(written())).toEqual(['box0', 'box1', 'pic', 'title', 'card'])
  })

  it('stays within its own list, and rows apart do not move', () => {
    const { ctx } = on(page, [])
    expect(canMoveAnimations(ctx, [0], -1)).toBe(false)
    expect(canMoveAnimations(ctx, [3], 1)).toBe(false)
    expect(canMoveAnimations(ctx, [4], -1)).toBe(false)
    expect(canMoveAnimations(ctx, [0, 3], 1)).toBe(false)
    expect(canMoveAnimations(ctx, [], 1)).toBe(false)
    expect(canMoveAnimations(ctx, [0, 1], 1)).toBe(true)
    moveAnimations(ctx, [0, 3], 1)
    expect(api.setAnimations).not.toHaveBeenCalled()
  })

  it('opened in the pane its steps move one by one', () => {
    const lineOf = (row: number) => ({ from: row, to: row })
    moveAnimations(on(page, [], [2]).ctx, [2], 1, lineOf)
    expect(kinds(written())).toEqual(['pic', 'box0', 'title', 'box1', 'card'])
  })

  it('Remove takes the effect whole, and picks the row that moves up', () => {
    const { ctx, state } = on(page, [], [1])
    deleteAnimations(ctx, [1])
    expect(kinds(written())).toEqual(['pic', 'title', 'card'])
    expect(state.selAnims).toEqual([1])
    deleteAnimations(on(page.slice(0, 1), [], [0]).ctx, [0])
    expect(written()).toEqual([])
  })
})

describe('the lines of the Animation Pane', () => {
  const page = [
    item({ sourceId: 'pic' }),
    item({ background: true }),
    item({ paragraph: 0 }),
    item({ paragraph: 1 }),
    item({ sourceId: 'title' }),
  ]

  it('fold an effect laid out by paragraph into one, until it is opened', () => {
    expect(animPaneLines(page, new Set()).map((l) => [l.from, l.to, l.key ?? null])).toEqual([
      [0, 0, null],
      [1, 3, 'box/fade/0'],
      [4, 4, null],
    ])
    expect(animPaneLines(page, new Set(['box/fade/0'])).map((l) => l.from)).toEqual([0, 1, 2, 3, 4])
  })

  it('a click picks a line with all its rows; Ctrl adds or drops it, Shift reaches it', () => {
    const line = { from: 1, to: 3 }
    expect(pickAnimLine([0], line, {})).toEqual([1, 2, 3])
    expect(pickAnimLine([0], line, { toggle: true })).toEqual([0, 1, 2, 3])
    expect(pickAnimLine([0, 1, 2, 3], line, { toggle: true })).toEqual([0])
    expect(pickAnimLine([0], line, { range: true })).toEqual([0, 1, 2, 3])
    expect(pickAnimLine([4], line, { range: true })).toEqual([4, 3, 2, 1])
    expect(pickAnimRows([0, 3, 1], 3, { toggle: true })).toEqual([0, 1])
  })
})

describe('previews', () => {
  it('an effect picked plays once with what it was read back as, unless AutoPreview is off', async () => {
    const { ctx, state } = on([], ['box'])
    applyAnimation(ctx, 'zoom')
    await settle()
    expect(state.hover).toMatchObject({
      applied: true,
      items: [{ sourceId: 'box', targetName: 'box' }],
    })
    const quiet = on([], ['box'])
    ;(quiet.ctx as { autoPreview: boolean }).autoPreview = false
    applyAnimation(quiet.ctx, 'zoom')
    await settle()
    expect(quiet.state.hover).toBeNull()
  })

  it('pointing at one plays it without writing anything, until the pointer leaves', async () => {
    const { ctx, state } = on([item({ effect: 'spin' })], ['box'])
    await hoverPreviewAnimation(ctx, 'zoom')
    expect(api.setAnimations).not.toHaveBeenCalled()
    expect(state.hover!.items.map((a) => a.effect)).toEqual(['zoom'])
    endHoverPreview(ctx)
    expect(state.hover).toBeNull()
    // a preview that comes back after the pointer has left is not shown
    const late = hoverPreviewAnimation(ctx, 'wipe')
    endHoverPreview(ctx)
    await late
    expect(state.hover).toBeNull()
  })
})
