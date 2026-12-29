// The log of a recovery copy: every edit comes back as it was, an edit is written once, a log that
// was cut off gives the state before, and a log of the first version stays readable.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BUCKETS, opNames, type Op } from '../../pdf/src/renderer/edit-ops'
import type { EditSnapshot } from '../../pdf/src/renderer/edit-state'
import { copyInkTiming, inkTimingOf } from '../../pdf/src/renderer/ink/ink-group'
import { restOf } from '../../pdf/src/renderer/ink/ink-erase'
import type { InkDrawing } from '../../pdf/src/renderer/ink/ink-stroke'
import {
  buildSavePdfRequest,
  createPdfEditStore,
  readPendingEdits,
  type PdfRequestExtras,
} from '../src/renderer/editors/pdf/edit'
import type { EditLog } from '../src/renderer/editors/pdf/edit/recovery/editLog'
import {
  createPendingEditsLog,
  pendingEditsState,
  type PendingEdits,
} from '../src/renderer/editors/pdf/edit/recovery/pendingEdits'
import type { Loggable } from '../src/renderer/editors/pdf/edit/recovery/values'
import { EDIT_PAGES, EVERY_OP, editContext, editModel, everyOp, stroke } from './helpers/everyEdit'

const EXTRAS: PdfRequestExtras = {
  annotationAuthor: 'Lee',
  savedStaticFormFills: undefined,
  savedBookmarks: [
    { index: 0, title: 'old', pageIndex: 1, top: null },
    { index: 1, title: 'was', pageIndex: 4, top: 12.5 },
  ] as unknown as PdfRequestExtras['savedBookmarks'],
}

function open() {
  let ids = 0
  return createPdfEditStore({ context: editContext, newId: () => `n${++ids}` })
}
const run = (store: ReturnType<typeof open>, ops: Op[]) => {
  const { failures } = store.dispatch(ops)
  expect(failures).toEqual([])
}
/** Nobody changes an edit that is made: whoever does would not find it written. */
function freeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return value
  if (value instanceof Uint8Array) return value
  Object.freeze(value)
  const inner = value instanceof Map || value instanceof Set ? value.values() : Object.values(value)
  for (const v of inner) freeze(v)
  return value
}

/** A log on a device that takes everything. */
class Device {
  bytes = new Uint8Array()
  readonly log: EditLog = createPendingEditsLog()
  async write(edits: EditSnapshot, extras: PdfRequestExtras = EXTRAS): Promise<number> {
    const { bytes, taken } = await this.log.add(pendingEditsState({ edits, extras }), () => {})
    this.bytes = new Uint8Array(Buffer.concat([this.bytes, bytes]))
    taken()
    expect(this.log.length).toBe(this.bytes.length)
    return bytes.length
  }
}

const requestOf = ({ edits, extras }: PendingEdits) => buildSavePdfRequest(edits, editModel, extras)
async function expectSame(log: Uint8Array, edits: EditSnapshot, extras = EXTRAS) {
  const back = await readPendingEdits(log)
  expect(back).toStrictEqual({ edits, extras })
  expect(requestOf(back)).toStrictEqual(requestOf({ edits, extras }))
}

describe('the log of a recovery copy', () => {
  it('gives back what any edit there is made', async () => {
    // an op that is new has to be added to helpers/everyEdit.ts
    expect(Object.keys(EVERY_OP).sort()).toEqual(opNames().sort())
    const store = open()
    const device = new Device()
    // the page order counts the page that was added, so ops go in the order of the table
    for (const op of everyOp()) {
      run(store, [op])
      const now = freeze(store.getSnapshot())
      await device.write(now)
      await expectSame(device.bytes, now)
    }
    const all = store.getSnapshot()
    for (const bucket of BUCKETS) {
      const value = all[bucket]
      const size = value instanceof Map || value instanceof Set ? value.size : value
      expect(size, bucket).toBeTruthy()
      if (Array.isArray(value)) expect(value.length, bucket).toBeGreaterThan(0)
    }
    // and in one go
    const once = new Device()
    await once.write(all)
    await expectSame(once.bytes, all)
    expect(once.bytes.length).toBeLessThan(device.bytes.length)
  })

  it('gives back what a person makes, erases, undoes and does again', async () => {
    let x = 20261227
    const random = (n: number) => {
      x = (Math.imul(x, 1_103_515_245) + 12_345) >>> 0
      return (x >>> 8) % n
    }
    const store = open()
    const device = new Device()
    let clock = 1_000_000
    for (let step = 0; step < 400; step++) {
      const { drawings } = store.getSnapshot()
      const some = drawings[random(Math.max(1, drawings.length))]
      const what = random(10)
      if (what < 4 || !some) {
        clock += random(3) * 900 + 400
        run(store, [{ op: 'addDrawing', drawing: stroke(random(EDIT_PAGES), step, clock) }])
      } else if (what < 6) {
        // a part of a stroke is erased: the rest takes its place and its time
        const input = some.input as InkDrawing
        const [path] = input.paths
        const cut = { ...input, paths: [path!.slice(0, 20), path!.slice(24)] } as InkDrawing
        const rest = restOf({ ...cut, widths: undefined, outlines: undefined }, [0, 1])
        run(store, [
          { op: 'removeDrawing', id: some.id },
          { op: 'addDrawing', drawing: rest },
        ])
        copyInkTiming(input, rest)
      } else if (what < 7) run(store, [{ op: 'moveDrawing', id: some.id, dx: 1.1, dy: 2.2 }])
      else if (what < 9) store.undo()
      else store.redo()
      freeze(store.getSnapshot())
      if (random(3) === 0) await device.write(store.getSnapshot())
      if (step % 20 === 19) {
        await device.write(store.getSnapshot())
        await expectSame(device.bytes, store.getSnapshot())
      }
    }
  })

  it('keeps the strokes that were written in a row one annotation', async () => {
    const store = open()
    const inks = [0, 1, 2].map((i) => stroke(0, 9, 5_000 + i * 400) as InkDrawing)
    for (const drawing of inks) run(store, [{ op: 'addDrawing', drawing }])
    const rest = restOf(inks[2]!, [0])
    run(store, [
      { op: 'removeDrawing', id: store.getSnapshot().drawings[2]!.id },
      { op: 'addDrawing', drawing: rest },
    ])
    copyInkTiming(inks[2]!, rest)
    const device = new Device()
    const edits = store.getSnapshot()
    await device.write(edits)
    expect(requestOf({ edits, extras: {} }).drawings).toHaveLength(1)
    await expectSame(device.bytes, edits)
    const back = await readPendingEdits(device.bytes)
    expect(back.edits.drawings.map((d) => inkTimingOf(d.input))).toEqual(
      edits.drawings.map((d) => inkTimingOf(d.input)),
    )
  })

  it('adds one stroke and a short state for one stroke more', async () => {
    const store = open()
    for (let i = 0; i < 1_000; i++)
      run(store, [{ op: 'addDrawing', drawing: stroke(i % EDIT_PAGES, i, 1_000 + i) }])
    const device = new Device()
    await device.write(store.getSnapshot())
    run(store, [{ op: 'addDrawing', drawing: stroke(0, 1_001, 9_000) }])
    const alone = open()
    run(alone, [{ op: 'addDrawing', drawing: stroke(0, 1_001, 9_000) }])
    const one = await new Device().write(alone.getSnapshot())
    expect(await device.write(store.getSnapshot())).toBeLessThan(one + 100)
    await expectSame(device.bytes, store.getSnapshot())
  })

  it('writes the bytes of a picture and of a recording once', async () => {
    const store = open()
    const device = new Device()
    const image = Buffer.alloc(300_000, 7).toString('base64')
    const box = [0, 0, 10, 10]
    run(store, [
      {
        op: 'addDrawing',
        id: 'p',
        drawing: { kind: 'picture', pageIndex: 0, box, angle: 0, image, format: 'png' },
      },
      {
        op: 'addRecording',
        recording: {
          id: 'r',
          name: 'one',
          createdMs: 1,
          durationMs: 1,
          fileName: 's.opus',
          mime: 'audio/ogg',
          bytes: new Uint8Array(200_000),
        },
      },
    ])
    expect(await device.write(store.getSnapshot())).toBeGreaterThan(600_000)
    run(store, [{ op: 'moveDrawing', id: 'p', dx: 1, dy: 1 }])
    run(store, [{ op: 'renameRecording', id: 'r', name: 'two' }])
    expect(await device.write(store.getSnapshot())).toBeLessThan(2_000)
    await expectSame(device.bytes, store.getSnapshot())
    expect(device.log.live).toBeGreaterThan(600_000)
    run(store, [{ op: 'removeDrawing', id: 'p' }])
    run(store, [{ op: 'removeRecording', id: 'r' }])
    await device.write(store.getSnapshot())
    expect(device.log.live).toBeLessThan(2_000)
    // brought back by undo: the picture is written anew only where it is not known any more
    store.undo()
    store.undo()
    expect(await device.write(store.getSnapshot())).toBeLessThan(2_000)
    await expectSame(device.bytes, store.getSnapshot())
  })

  it('writes at the same place again what the device did not take', async () => {
    const store = open()
    const device = new Device()
    run(store, [{ op: 'addDrawing', drawing: stroke(0, 1) }])
    await device.write(store.getSnapshot())
    run(store, [{ op: 'addDrawing', drawing: stroke(0, 2) }])
    const before = device.log.length
    await device.log.add(
      pendingEditsState({ edits: store.getSnapshot(), extras: EXTRAS }),
      () => {},
    )
    expect(device.log.length).toBe(before)
    run(store, [{ op: 'addDrawing', drawing: stroke(0, 3) }])
    await device.write(store.getSnapshot())
    await expectSame(device.bytes, store.getSnapshot())
  })

  it('gives the state before when it is cut off anywhere', async () => {
    const store = open()
    const device = new Device()
    const states: { end: number; edits: EditSnapshot }[] = []
    const image = Buffer.alloc(900, 3).toString('base64')
    const box = [0, 0, 10, 10]
    for (const drawing of [
      stroke(0, 1, 100),
      { kind: 'picture', pageIndex: 0, box, angle: 0, image, format: 'png' },
      stroke(1, 2, 900),
    ]) {
      run(store, [{ op: 'addDrawing', drawing }])
      await device.write(store.getSnapshot())
      states.push({ end: device.bytes.length, edits: store.getSnapshot() })
    }
    for (let end = 0; end <= device.bytes.length; end += end % 97 === 0 ? 1 : 3) {
      const cut = device.bytes.slice(0, end)
      const last = states.filter((s) => s.end <= end).at(-1)
      if (last) expect((await readPendingEdits(cut)).edits).toStrictEqual(last.edits)
      else await expect(readPendingEdits(cut)).rejects.toThrow('no whole state')
    }
  })

  it('gives the state before when the last one cannot be read', async () => {
    const store = open()
    const device = new Device()
    run(store, [{ op: 'addDrawing', drawing: stroke(0, 1) }])
    const first = store.getSnapshot()
    await device.write(first)
    const end = device.bytes.length
    run(store, [{ op: 'addDrawing', drawing: stroke(0, 2) }])
    await device.write(store.getSnapshot())
    // the JSON of the second stroke
    device.bytes[end + 16] = 0
    expect((await readPendingEdits(device.bytes)).edits).toStrictEqual(first)
  })

  it('refuses what it cannot hold', async () => {
    // the type check refuses it first
    const whole: Loggable<{ a: number[]; m: Map<string, { b?: Uint8Array }> }> = {
      a: [1],
      m: new Map(),
    }
    // @ts-expect-error a Blob has methods
    const blob: Loggable<{ a: Blob }> = { a: new Blob() }
    // @ts-expect-error a function
    const act: Loggable<{ list: { run: () => void }[] }> = { list: [{ run: () => {} }] }
    expect([whole, blob, act]).toHaveLength(3)

    const log = createPendingEditsLog()
    for (const value of [() => {}, new Date(), new Blob(), new Float32Array(2), Symbol('s')])
      await expect(log.add({ edits: { markups: [{ value }] } }, () => {})).rejects.toThrow('cannot')
  })

  it('reads a log of version 1 as it was when that version was made', async () => {
    // The app updates itself while it is behind others, and ends then: the copy is of the version
    // before. This file is never made anew. A new version of the log gets a file of its own.
    const file = join(__dirname, 'fixtures/pdf-recovery-v1.edits')
    const expected = join(__dirname, 'fixtures/pdf-recovery-v1.json')
    const plain = (value: unknown) =>
      JSON.parse(
        JSON.stringify(value, (_, v: unknown) => {
          if (v instanceof Map) return { map: [...v] }
          if (v instanceof Set) return { set: [...v] }
          return v instanceof Uint8Array ? { bytes: Buffer.from(v).toString('base64') } : v
        }),
      ) as unknown
    if (process.env.MAKE_RECOVERY_V1 && !existsSync(file)) {
      const store = open()
      run(store, everyOp())
      const device = new Device()
      await device.write(store.getSnapshot())
      writeFileSync(file, device.bytes)
      const times = store.getSnapshot().drawings.map((d) => inkTimingOf(d.input) ?? null)
      const all = { edits: store.getSnapshot(), extras: EXTRAS, times }
      writeFileSync(expected, `${JSON.stringify(plain(all))}\n`)
    }
    const back = await readPendingEdits(new Uint8Array(readFileSync(file)))
    const times = back.edits.drawings.map((d) => inkTimingOf(d.input) ?? null)
    // a bucket that came later is there too, empty
    expect(plain({ ...back, times })).toMatchObject(
      JSON.parse(readFileSync(expected, 'utf8')) as object,
    )
    expect(back.edits.formEdits).toBeInstanceOf(Map)
    expect(back.edits.deleted).toBeInstanceOf(Set)
    expect(back.edits.recordings!.added[0]!.bytes).toBeInstanceOf(Uint8Array)
  })
})
