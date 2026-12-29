/**
 * The pictures and films of a large deck stay in its file. An edit reads none that it has nothing
 * to do with: that would take longer than the edit, and a film can be longer than what memory takes.
 */
import { describe, expect, it } from 'vitest'
import {
  copyElementData,
  copySlide,
  createBlankPptx,
  openPptx,
  partsToSave,
  type FilePart,
  type OpenedPptx,
} from '@genoffice/pptx-engine'
import { runTxn } from '../src/ops/executor'
import type { Op } from '../src/ops/registry'
import '../src/ops/index'

const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const png = new Uint8Array(Buffer.from(PNG, 'base64'))
const offset = { x: 0, y: 0, cx: 914400, cy: 914400 }

const readNot = (): never => {
  throw new Error('it was read')
}
const inFile = (size: number): FilePart => ({ size, bytes: readNot, head: readNot, slice: readNot })

function run(opened: OpenedPptx, op: Op, isolation: 'atomic' | 'per_op' = 'atomic') {
  const result = runTxn(opened, { ops: [op], isolation })
  expect(result.failures ?? [], op.op).toEqual([])
  expect(result.applied, op.op).toBe(true)
  return result.records![0]!
}

/** A deck with a film of 5 GB, a picture and some text on its first slide */
async function deck() {
  const opened = await openPptx(await createBlankPptx())
  const film = inFile(5 * 1024 ** 3)
  const picture = inFile(3_000_000)
  const target = { slide: 0 }
  const media = { op: 'addMedia', target, kind: 'video', bytes: new Uint8Array(100), ext: 'mp4' }
  const filmId = run(opened, { ...media, offset, poster: { bytes: png, ext: 'png' } }).created![0]!
  run(opened, { op: 'addPicture', target, bytes: png.slice(0, 60), ext: 'png', offset })
  const text = [{ runs: [{ text: 'Some words' }] }]
  const words = { op: 'addElement', target, kind: 'textbox', offset, paragraphs: text }
  const textId = run(opened, words).created![0]!
  const { entries } = opened.archive
  const path = (ending: RegExp) => [...entries.keys()].filter((p) => ending.test(p)).at(-1)!
  const paths = { film: path(/\.mp4$/), picture: path(/\/image\d+\.png$/) }
  entries.set(paths.film, film)
  entries.set(paths.picture, picture)
  return { opened, film, filmId, textId, paths }
}

describe('parts that are still in a file', () => {
  it.each(['atomic', 'per_op'] as const)('are not read by edits (%s)', async (isolation) => {
    const { opened, film, textId, paths } = await deck()
    const { entries } = opened.archive
    const el = { slide: 0, el: textId }
    const target = { slide: 0 }
    const edits: Op[] = [
      { op: 'setText', target: el, paragraphs: [{ runs: [{ text: 'Other words' }] }] },
      { op: 'setFill', target: el, fill: '#FF0000' },
      { op: 'addPicture', target, bytes: png, ext: 'png', offset },
      { op: 'addTable', target, rows: 2, cols: 2, offset },
      { op: 'setNotes', target, text: 'A note' },
      { op: 'findReplace', find: 'Other', replace: 'New' },
      { op: 'setSlideSize', cx: 9144000, cy: 6858000 },
      { op: 'duplicateSlide', target },
      { op: 'moveSlide', target, to: 1 },
      { op: 'addBlankSlide', target },
      { op: 'deleteSlide', target: { slide: 1 } },
    ]
    for (const edit of edits) run(opened, edit, isolation)
    // nor by taking one back, or trying it out
    const failing = { op: 'setText', target: { slide: 0, el: 'none' }, paragraphs: [] }
    expect(runTxn(opened, { ops: [edits[4]!, failing] }).applied).toBe(false)
    expect(runTxn(opened, { ops: edits.slice(4, 6), dryRun: true }).failures ?? []).toEqual([])
    expect(entries.part(paths.film)).toBe(film)
    expect(partsToSave(opened).find(([path]) => path === paths.film)![1]).toBe(film)
  })

  it('are not read when a slide or a film is copied, to this deck or another', async () => {
    const { opened, film, filmId } = await deck()
    const slide = copySlide(opened, 0)!
    const items = [
      copyElementData(
        opened,
        opened.deck.slides[0]!,
        opened.deck.slides[0]!.elements.find((el) => el.id === filmId)!,
      ),
    ]
    const other = await openPptx(await createBlankPptx())
    for (const to of [opened, other]) {
      run(to, { op: 'pasteSlide', afterIndex: 0, bundle: slide, mode: 'theme' })
      run(to, { op: 'pasteSlide', afterIndex: 0, bundle: slide, mode: 'source' })
      for (let i = 0; i < 2; i++)
        run(to, { op: 'pasteElements', target: { slide: 0 }, items, dx: 0, dy: 0 })
      // an element shares its film with the one it was copied from
      const { paths } = await deck()
      const parts = [...to.archive.entries.parts()]
      const films = parts.filter(([, part]) => part === film).map(([path]) => path)
      expect(films).toContain(paths.film)
    }
  })

  it('go with the last slide that had them', async () => {
    const { opened, film } = await deck()
    run(opened, { op: 'addBlankSlide', target: { slide: 0 } })
    run(opened, { op: 'deleteSlide', target: { slide: 0 } })
    expect([...opened.archive.entries.unread()]).not.toContain(film)
  })
})
