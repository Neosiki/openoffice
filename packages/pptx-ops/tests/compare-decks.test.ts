import { describe, expect, it } from 'vitest'
import {
  addChart,
  addElement,
  addPicture,
  addSlideComment,
  addTable,
  compareDecks,
  createBlankPptx,
  getSlideAnimations,
  getSlideComments,
  getSlideHidden,
  getSlideNotes,
  getSlideTransition,
  groupElements,
  openPptx,
  savePptx,
  type OpenedPptx,
  type SlideComparison,
  type TextElement,
} from '@genoffice/pptx-engine'
import { validatePptx, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { runTxn, takeOps, type SlidePick } from '../src/index'

const PNG = (n: number): Uint8Array =>
  new Uint8Array(
    Buffer.concat([
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        'base64',
      ),
      Buffer.from([n]),
    ]),
  )

const words = (text: string) => [{ runs: [{ text }] }]
const at = (x: number, y: number) => ({ x: x * 12700, y: y * 12700, cx: 1524000, cy: 762000 })

const run = (opened: OpenedPptx, ...ops: Array<Record<string, unknown>>) => {
  const r = runTxn(opened, { ops: ops as never })
  expect(r.failures ?? []).toEqual([])
  return r
}
const reopened = async (opened: OpenedPptx) => openPptx(await savePptx(opened))
const el = (opened: OpenedPptx, slide: number, i: number) => opened.deck.slides[slide]!.elements[i]!
const textOf = (opened: OpenedPptx, slide: number, i: number) =>
  (el(opened, slide, i) as TextElement)
    .text!.paragraphs.map((p) => p.runs.map((r) => r.text).join(''))
    .join('\n')

/** Six slides, each with a title of its own and two shapes */
async function base(): Promise<Uint8Array> {
  const opened = await openPptx(await createBlankPptx())
  for (let i = 1; i < 6; i++) run(opened, { op: 'addBlankSlide', target: { slide: i - 1 } })
  opened.deck.slides.forEach((slide, i) => {
    slide.elements = []
    addElement(slide, {
      kind: 'textbox',
      offset: at(40, 20),
      paragraphs: words(`Slide number ${'abcdef'[i]}`),
    })
    addElement(slide, { kind: 'rect', offset: at(100, 200), paragraphs: words(`Shape ${i} one`) })
    addElement(slide, {
      kind: 'ellipse',
      offset: at(300, 200),
      paragraphs: words(`Shape ${i} two`),
    })
  })
  return savePptx(opened)
}

async function two(change: (theirs: OpenedPptx) => void | Promise<void>) {
  const bytes = await base()
  const mine = await openPptx(bytes)
  const theirs = await openPptx(bytes)
  await change(theirs)
  return { mine, theirs: await reopened(theirs) }
}

const changed = (slides: SlideComparison[]) =>
  slides.filter(
    (s) =>
      s.moved ||
      s.mine === undefined ||
      s.other === undefined ||
      s.objects.length ||
      s.aspects.length,
  )

/** Takes what was picked, and all there is without picks; what is left is compared again */
function take(mine: OpenedPptx, theirs: OpenedPptx, picks?: SlidePick[]) {
  const c = compareDecks(mine, theirs)
  const ops = takeOps(mine, theirs, c, picks ?? c.slides.map((_s, i) => ({ at: i })))!
  expect(ops).not.toBeNull()
  run(mine, ...ops)
  return changed(compareDecks(mine, theirs).slides)
}

describe('comparing a deck with a copy of it', () => {
  it('finds nothing in an untouched copy, saved again or not', async () => {
    const { mine, theirs } = await two(() => {})
    expect(changed(compareDecks(mine, theirs).slides)).toEqual([])
    expect(compareDecks(mine, theirs)).toMatchObject({ size: false, design: false })
  })

  it('does not take for a change what a program writes anew', async () => {
    const { mine, theirs } = await two((t) => {
      const shape = el(t, 0, 0)
      const run =
        /<a:r>(<a:rPr\b[^>]*?(?:\/>|>[\s\S]*?<\/a:rPr>))?<a:t>Slide number a<\/a:t><\/a:r>/
      shape.anchor.originalXml = shape.anchor.originalXml.replace(run, (_all, rPr = '<a:rPr/>') => {
        const said = (rPr as string).replace('<a:rPr', '<a:rPr dirty="0" err="1"')
        return `<a:r>${rPr}<a:t>Slide num</a:t></a:r><a:r>${said}<a:t>ber a</a:t></a:r>`
      })
      t.deck.slides[0]!.structureDirty = true
    })
    expect(el(theirs, 0, 0).anchor.originalXml).toContain('Slide num</a:t>')
    expect(changed(compareDecks(mine, theirs).slides)).toEqual([])
  })

  it.each<[string, (t: OpenedPptx) => void, object]>([
    [
      'text',
      (t) =>
        run(t, {
          op: 'setText',
          target: { slide: 1, el: el(t, 1, 1).id },
          paragraphs: words('Other words'),
        }),
      { parts: [{ part: 'text', what: ['words'] }], words: { other: 'Other words' } },
    ],
    [
      'the look of the text',
      (t) =>
        run(t, { op: 'setFont', target: { slide: 1, el: el(t, 1, 1).id }, font: { bold: true } }),
      { parts: [{ part: 'text', what: ['wordsLook'] }] },
    ],
    [
      'place, size and angle',
      (t) =>
        run(t, {
          op: 'setTransform',
          target: { slide: 1, el: el(t, 1, 1).id },
          box: { x: 0, y: 0, cx: 999999, cy: 999999 },
          rotDeg: 30,
        }),
      { parts: [{ part: 'frame', what: ['moved', 'resized', 'turned'] }] },
    ],
    [
      'fill',
      (t) => run(t, { op: 'setFill', target: { slide: 1, el: el(t, 1, 1).id }, fill: '#FF0000' }),
      { parts: [{ part: 'look', what: ['fill'] }] },
    ],
    [
      'alt text',
      (t) =>
        run(t, {
          op: 'setElementAltText',
          target: { slide: 1, el: el(t, 1, 1).id },
          text: 'A box',
        }),
      { parts: [{ part: 'info', what: ['alt'] }] },
    ],
  ])('finds and takes %s of one object', async (_name, change, found) => {
    const { mine, theirs } = await two(change)
    const list = changed(compareDecks(mine, theirs).slides)
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ mine: 1, other: 1, aspects: [] })
    expect(list[0]!.objects).toHaveLength(1)
    expect(list[0]!.objects[0]).toMatchObject({ kind: 'changed', mine: 1, other: 1, ...found })
    expect(take(mine, theirs)).toEqual([])
    expect(changed(compareDecks(await reopened(mine), theirs).slides)).toEqual([])
  })

  it('takes one part of an object and leaves the rest', async () => {
    const { mine, theirs } = await two((t) => {
      const target = { slide: 0, el: el(t, 0, 1).id }
      run(
        t,
        { op: 'setText', target, paragraphs: words('New') },
        { op: 'setFill', target, fill: '#00FF00' },
        { op: 'setTransform', target, box: { ...at(100, 200), x: 0, y: 0 } },
      )
    })
    const only = (part: 'text' | 'look' | 'frame') =>
      take(mine, theirs, [
        { at: 0, picks: { objects: [{ mine: 1, other: 1, parts: [part] }] } },
      ])[0]?.objects[0]?.parts.map((p) => p.part)
    expect(only('look')).toEqual(['frame', 'text'])
    expect(textOf(mine, 0, 1)).toBe('Shape 0 one')
    expect(only('text')).toEqual(['frame'])
    expect(only('frame')).toBeUndefined()
    expect(el(mine, 0, 1).transform.offset).toMatchObject({ x: 0, y: 0 })
  })

  it('takes an object that is new, one that went, and the order they lie in', async () => {
    const { mine, theirs } = await two((t) => {
      addElement(t.deck.slides[0]!, {
        kind: 'rect',
        offset: at(400, 20),
        paragraphs: words('New one'),
      })
      run(
        t,
        { op: 'deleteElement', target: { slide: 1, el: el(t, 1, 2).id } },
        { op: 'reorderElement', target: { slide: 2, el: el(t, 2, 0).id }, dir: 'front' },
      )
    })
    const list = changed(compareDecks(mine, theirs).slides)
    expect(
      list.map((s) => [s.mine, s.objects.map((o) => o.kind), s.aspects.map((a) => a.aspect)]),
    ).toEqual([
      [0, ['added'], []],
      [1, ['removed'], []],
      [2, [], ['order']],
    ])
    expect(take(mine, theirs)).toEqual([])
    expect(textOf(mine, 0, 3)).toBe('New one')
    expect(textOf(mine, 2, 2)).toBe('Slide number c')
  })

  it('puts a new object over the one it lies over there, and keeps what only this deck has', async () => {
    const { mine, theirs } = await two((t) => {
      addElement(t.deck.slides[0]!, {
        kind: 'rect',
        offset: at(400, 20),
        paragraphs: words('New one'),
      })
      const { elements } = t.deck.slides[0]!
      elements.splice(1, 0, elements.pop()!)
    })
    addElement(mine.deck.slides[0]!, {
      kind: 'star5',
      offset: at(10, 400),
      paragraphs: words('Mine'),
    })
    take(mine, theirs, [{ at: 0, picks: { objects: [{ other: 1 }] } }])
    expect([0, 1, 2, 3, 4].map((i) => textOf(mine, 0, i))).toEqual([
      'Slide number a',
      'New one',
      'Shape 0 one',
      'Shape 0 two',
      'Mine',
    ])
    const ids = [...mine.deck.slides[0]!.originalXml.matchAll(/<p:cNvPr\b[^>]*\sid="(\d+)"/g)].map(
      (m) => m[1],
    )
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('what is around the objects', () => {
  it('is found and taken: notes, transition, animation, background, hidden, comments', async () => {
    const { mine, theirs } = await two((t) => {
      run(
        t,
        { op: 'setNotes', target: { slide: 0 }, text: 'Say this' },
        { op: 'setTransition', target: { slide: 1 }, kind: 'fade' },
        { op: 'addAnimation', target: { slide: 2, el: el(t, 2, 1).id }, effect: 'fade' },
        { op: 'setBackground', target: { slide: 3 }, kind: 'solid', color: '#112233' },
        { op: 'setHidden', target: { slide: 4 }, hidden: true },
      )
      addSlideComment(t, 5, { author: 'Kim', text: 'Is this right?' })
    })
    addSlideComment(mine, 5, { author: 'Lee', text: 'My own' })
    const list = changed(compareDecks(mine, theirs).slides)
    expect(list.map((s) => [s.mine, s.objects.length, s.aspects.map((a) => a.aspect)])).toEqual([
      [0, 0, ['notes']],
      [1, 0, ['transition']],
      [2, 0, ['animation']],
      [3, 0, ['background']],
      [4, 0, ['hidden']],
      [5, 0, ['comments']],
    ])
    expect(take(mine, theirs)).toEqual([])
    const { slides } = mine.deck
    expect(getSlideNotes(mine.archive, slides[0]!.path)).toBe('Say this')
    expect(getSlideTransition(slides[1]!)).toBe('fade')
    expect(getSlideAnimations(slides[2]!)).toHaveLength(1)
    expect(slides[3]!.background).toMatchObject({ type: 'solid' })
    expect(getSlideHidden(slides[4]!)).toBe(true)
    expect(
      getSlideComments(mine.archive, slides[5]!.path).map((c) => `${c.author}: ${c.text}`),
    ).toEqual(['Lee: My own', 'Kim: Is this right?'])
    expect(changed(compareDecks(await reopened(mine), theirs).slides)).toEqual([])
  })

  it('goes back to having none', async () => {
    const { mine: theirs, theirs: mine } = await two((t) => {
      run(
        t,
        { op: 'setTransition', target: { slide: 1 }, kind: 'fade' },
        { op: 'addAnimation', target: { slide: 1, el: el(t, 1, 1).id }, effect: 'fade' },
        { op: 'setBackground', target: { slide: 1 }, kind: 'solid', color: '#112233' },
      )
    })
    expect(take(mine, theirs)).toEqual([])
    expect(getSlideTransition(mine.deck.slides[1]!)).toBe('none')
    expect(getSlideAnimations(mine.deck.slides[1]!)).toEqual([])
    expect(mine.deck.slides[1]!.bgOwn).toBeFalsy()
  })

  it('leaves out the effect of an object that is not taken', async () => {
    const { mine, theirs } = await two((t) => {
      addElement(t.deck.slides[0]!, {
        kind: 'rect',
        offset: at(400, 20),
        paragraphs: words('New one'),
      })
      run(
        t,
        { op: 'addAnimation', target: { slide: 0, el: el(t, 0, 1).id }, effect: 'fade' },
        { op: 'addAnimation', target: { slide: 0, el: el(t, 0, 3).id }, effect: 'fade' },
      )
    })
    take(mine, theirs, [{ at: 0, picks: { aspects: ['animation'] } }])
    expect(getSlideAnimations(mine.deck.slides[0]!)).toHaveLength(1)
  })
})

describe('objects made of parts', () => {
  const both = async (make: (t: OpenedPptx) => void, change: (t: OpenedPptx) => void) => {
    const made = await openPptx(await base())
    make(made)
    const bytes = await savePptx(made)
    const [mine, theirs] = [await openPptx(bytes), await openPptx(bytes)]
    change(theirs)
    return { mine, theirs: await reopened(theirs) }
  }
  const content = (mine: OpenedPptx, theirs: OpenedPptx) =>
    changed(compareDecks(mine, theirs).slides).flatMap((s) =>
      s.objects.flatMap((o) => o.parts.flatMap((p) => p.what)),
    )

  it('a table names the cells that have another text', async () => {
    const { mine, theirs } = await both(
      (t) => addTable(t, 0, { rows: 2, cols: 2, offset: at(40, 300) }),
      (t) =>
        run(t, {
          op: 'setTableCell',
          target: { slide: 0, el: el(t, 0, 3).id },
          row: 1,
          col: 0,
          paragraphs: words('New'),
        }),
    )
    const [slide] = changed(compareDecks(mine, theirs).slides)
    expect(slide!.objects[0]).toMatchObject({
      whole: true,
      cells: [{ row: 1, col: 0, mine: '', other: 'New' }],
    })
    expect(take(mine, theirs)).toEqual([])
  })

  it('a chart is told by its data and not by the workbook behind it', async () => {
    const chart = (n: number) => ({
      kind: 'bar' as const,
      categories: ['a', 'b'],
      series: [{ name: 's', values: [1, n] }],
      offset: at(40, 300),
    })
    const { mine, theirs } = await both(
      (t) => addChart(t, 0, chart(2) as never),
      (t) =>
        run(t, {
          op: 'setChart',
          target: { slide: 0, el: el(t, 0, 3).id },
          patch: { series: [{ name: 's', values: [1, 9] }] },
        }),
    )
    expect(content(mine, theirs)).toEqual(['chart'])
    expect(take(mine, theirs)).toEqual([])
    expect(changed(compareDecks(await reopened(mine), theirs).slides)).toEqual([])
  })

  it('a picture that became another, and a diagram', async () => {
    const { mine, theirs } = await both(
      (t) => {
        addPicture(t, t.deck.slides[0]!, { bytes: PNG(1), ext: 'png', offset: at(40, 300) })
        run(t, {
          op: 'addSmartArt',
          target: { slide: 1 },
          layout: 'list',
          items: ['one', 'two'],
          offset: at(40, 300),
          real: true,
        })
      },
      (t) => {
        run(t, {
          op: 'replacePicture',
          target: { slide: 0, el: el(t, 0, 3).id },
          bytes: PNG(2),
          ext: 'png',
        })
        run(t, {
          op: 'setSmartArtItems',
          target: { slide: 1, el: el(t, 1, 3).id },
          items: ['one', 'three'],
        })
      },
    )
    expect(content(mine, theirs)).toEqual(['image', 'smartart'])
    expect(take(mine, theirs)).toEqual([])
    const again = await reopened(mine)
    expect(changed(compareDecks(again, theirs).slides)).toEqual([])
    // the picture that is gone is not carried along
    const pictures = [...again.archive.entries.keys()].filter((p) => p.startsWith('ppt/media/'))
    expect(pictures).toHaveLength(1)
  })

  it('a group comes over whole, and an effect on a member stays on it', async () => {
    const { mine, theirs } = await both(
      (t) => {
        groupElements(t, 0, [el(t, 0, 1).id, el(t, 0, 2).id])
      },
      (t) => {
        const group = el(t, 0, 1) as never as { id: string; children: Array<{ id: string }> }
        run(t, {
          op: 'setFill',
          target: { slide: 0, el: group.children[0]!.id },
          group: group.id,
          fill: '#FF0000',
        })
      },
    )
    expect(content(mine, theirs)).toEqual(['members'])
    expect(take(mine, theirs)).toEqual([])
  })
})

describe('slides', () => {
  it('that were added, deleted and moved are found and taken', async () => {
    const { mine, theirs } = await two((t) => {
      run(t, { op: 'moveSlide', target: { slide: 5 }, to: 1 })
      run(t, { op: 'deleteSlide', target: { slide: 3 } })
      run(t, { op: 'addBlankSlide', target: { slide: 3 } })
      addElement(t.deck.slides[4]!, {
        kind: 'textbox',
        offset: at(40, 20),
        paragraphs: words('Brand new'),
      })
      run(t, { op: 'setNotes', target: { slide: 4 }, text: 'Its notes' })
    })
    const { slides } = compareDecks(mine, theirs)
    expect(slides.map((s) => [s.mine, s.other, !!s.moved])).toEqual([
      [0, 0, false],
      [1, 2, false],
      [2, undefined, false],
      [3, 3, false],
      [undefined, 4, false],
      [4, 5, false],
      [5, 1, true],
    ])
    expect(take(mine, theirs)).toEqual([])
    expect(mine.deck.slides.map((_s, i) => textOf(mine, i, 0))).toEqual(
      theirs.deck.slides.map((_s, i) => textOf(theirs, i, 0)),
    )
    expect(getSlideNotes(mine.archive, mine.deck.slides[4]!.path)).toBe('Its notes')
  })

  it('one goes to its place there, and keeps what is on it', async () => {
    const { mine, theirs } = await two((t) => {
      const target = { slide: 5, el: el(t, 5, 0).id }
      run(t, { op: 'setText', target, paragraphs: words('Another title') })
      run(t, { op: 'moveSlide', target: { slide: 5 }, to: 0 })
    })
    const at = compareDecks(mine, theirs).slides.findIndex((s) => s.moved)
    const rest = take(mine, theirs, [{ at, picks: {}, move: true }])
    expect(textOf(mine, 0, 0)).toBe('Slide number f')
    expect(rest).toHaveLength(1)
    expect(rest[0]).toMatchObject({ mine: 0, other: 0, objects: [{ kind: 'changed' }] })
    expect(rest[0]!.moved).toBeUndefined()
  })

  it('one is taken without the others', async () => {
    const { mine, theirs } = await two((t) => {
      run(t, { op: 'deleteSlide', target: { slide: 0 } })
      run(t, { op: 'deleteSlide', target: { slide: 0 } })
    })
    const rest = take(mine, theirs, [{ at: 1 }])
    expect(rest).toHaveLength(1)
    expect(textOf(mine, 0, 0)).toBe('Slide number a')
    expect(mine.deck.slides).toHaveLength(5)
  })

  it('of two decks without anything in common are not paired by number', async () => {
    const mine = await openPptx(await base())
    const theirs = await openPptx(await createBlankPptx())
    addElement(theirs.deck.slides[0]!, {
      kind: 'textbox',
      offset: at(200, 300),
      paragraphs: words('Wholly different'),
    })
    const { slides } = compareDecks(mine, theirs)
    expect(slides.filter((s) => s.mine !== undefined && s.other !== undefined)).toEqual([])
    // the last slide of a deck stays: everything else is taken
    run(
      mine,
      ...takeOps(
        mine,
        theirs,
        compareDecks(mine, theirs),
        slides.map((_s, i) => ({ at: i })),
      )!,
    )
    expect(mine.deck.slides.map((_s, i) => textOf(mine, i, 0))).toEqual(['Wholly different'])
  })

  it('a link to another slide goes to its counterpart, or away', async () => {
    const { mine, theirs } = await two((t) => {
      run(t, { op: 'moveSlide', target: { slide: 5 }, to: 0 })
      run(t, { op: 'addBlankSlide', target: { slide: 5 } })
      const link = (i: number, to: number) =>
        run(t, {
          op: 'setLink',
          target: { slide: 1, el: el(t, 1, i).id },
          link: { kind: 'slide', slideIndex: to },
        })
      link(1, 0)
      link(2, 6)
    })
    const c = compareDecks(mine, theirs)
    const i = c.slides.findIndex((s) => s.mine === 0)
    run(mine, ...takeOps(mine, theirs, c, [{ at: i }])!)
    const rels = mine.archive.readText(
      mine.deck.slides[0]!.path.replace('slides/', 'slides/_rels/') + '.rels',
    )!
    const jumps = [...rels.matchAll(/relationships\/slide"[^>]*Target="([^"]*)"/g)].map((m) => m[1])
    expect(jumps.map((j) => j!.replace(/^.*\//, ''))).toEqual([
      mine.deck.slides[5]!.path.replace(/^.*\//, ''),
    ])
  })
})

describe.skipIf(!xmllintAvailable() && !process.env.CI)('schema', () => {
  it('what was put together from two objects is in the order the schema has', async () => {
    const { mine, theirs } = await two((t) => {
      const target = { slide: 0, el: el(t, 0, 1).id }
      run(
        t,
        { op: 'setText', target, paragraphs: words('New') },
        { op: 'setFill', target, fill: '#00FF00' },
        { op: 'setBackground', target: { slide: 0 }, kind: 'solid', color: '#112233' },
        { op: 'setTransition', target: { slide: 0 }, kind: 'fade' },
        { op: 'addAnimation', target, effect: 'fade' },
      )
      addSlideComment(t, 0, { author: 'Kim', text: 'Is this right?' })
      run(t, { op: 'duplicateSlide', target: { slide: 1 } })
    })
    take(mine, theirs, [{ at: 0, picks: { objects: [{ mine: 1, other: 1, parts: ['look'] }] } }])
    take(mine, theirs)
    expect(await validatePptx(await savePptx(mine))).toEqual([])
  })
})
