// When the recovery copy of a PDF is written, begun anew and left alone, over a phone in memory.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { orderRecovery } from '../src/renderer/recoveryOrder'
import { createMobileClient, type MobileClient } from '@genoffice/mobile-bridge/transport'
import type { DrawingInput } from '../../pdf/src/shared/ipc'
import type { PdfRequestExtras } from '../src/renderer/editors/pdf/edit'
import { LOG_LARGE_BYTES } from '../src/renderer/editors/pdf/edit/recovery/recoveryCopy'
import { stroke } from './helpers/everyEdit'
import {
  bigPdf,
  docState,
  openStudy,
  setUpStudy,
  tearDownStudy,
  textPdf,
  type StudyOptions,
} from './helpers/pdfStudy'
import { RecoveryDevice } from './helpers/recoveryDevice'

vi.setConfig({ testTimeout: 60_000 })
beforeEach(setUpStudy)
afterEach(tearDownStudy)

const BEGIN = 'mobile_recovery_begin'
const APPEND = 'mobile_recovery_append'

async function start({ large, ...options }: StudyOptions & { large?: boolean } = {}) {
  const device = new RecoveryDevice()
  const clock = { now: 1_000_000 }
  const wanted: Promise<void>[] = []
  const study = await openStudy(large ? await bigPdf() : await textPdf(['One', 'Two']), undefined, {
    device,
    now: () => clock.now,
    ...options,
    host: { wantRecovery: () => void wanted.push(write()), ...options.host },
  })
  const write = () => study.doc.writeRecovery!(docState())
  let seed = 0
  return {
    ...study,
    device,
    clock,
    wanted,
    write,
    draw: (drawing: DrawingInput = stroke(0, ++seed, clock.now)) =>
      expect(study.edit.services.dispatch([{ op: 'addDrawing', drawing }]).failures).toEqual([]),
    /** The person rests, and App's timer goes off. */
    rest: async (ms = 2_000) => {
      clock.now += ms
      await write()
    },
    drawn: async () => (await device.pending('k1')).edits.drawings.length,
    leave: () => vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden'),
  }
}

describe('the recovery copy of a PDF', () => {
  it('is written every ten seconds while the person writes without a pause', async () => {
    const s = await start()
    const at: number[] = []
    s.device.before = (command) => {
      if (command === APPEND) at.push((s.clock.now - 1_000_000) / 1_000)
    }
    for (let second = 0; second < 45; second++) {
      s.draw()
      await Promise.all(s.wanted)
      s.clock.now += 1_000
    }
    expect(at).toEqual([10, 21, 32, 43])
    expect(await s.drawn()).toBe(44)
  })

  it('is written at once when the app is left, and has it all', async () => {
    const s = await start()
    s.draw()
    s.leave()
    await s.write()
    expect(await s.drawn()).toBe(1)
    s.draw()
    await s.write()
    expect(await s.drawn()).toBe(2)
    expect(s.device.count(BEGIN)).toBe(1)
  })

  it('has what was written while its document was on its way', async () => {
    const s = await start()
    s.draw()
    s.device.before = (command) => {
      if (command === BEGIN) s.draw()
    }
    await s.rest()
    expect(await s.drawn()).toBe(2)
    // and nothing is left to write
    await s.rest()
    expect(s.device.count(APPEND)).toBe(1)
  })

  it('is begun anew at once after everything was undone', async () => {
    const s = await start()
    for (let n = 1; n <= 3; n++) {
      s.draw()
      await s.rest()
      expect(s.device.count(BEGIN)).toBe(n)
      expect(await s.drawn()).toBe(1)
      s.edit.services.undo()
      // App deletes the copy of a document that is as its file
      s.device.discard('k1')
    }
  })

  it.each([false, true])(
    'is there again when a text box is typed in and closed, over and over (large: %s)',
    async (large) => {
      const s = await start({
        large,
        host: {
          // as App does with a document that is as its file
          markDirty: (dirty) => void (dirty || s.device.discard('k1')),
        },
      })
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      try {
        for (let n = 1; n <= 3; n++) {
          const text: DrawingInput = {
            kind: 'freetext',
            pageIndex: 0,
            rect: [0, 0, 100, 20],
            text: `box ${n}`,
            fontSize: 12,
            color: [0, 0, 0],
            bold: false,
            font: 'arial',
          }
          const close = s.edit.services.registerDraft({
            flush: async () => true,
            peek: async () => [{ op: 'addDrawing', drawing: text }],
            undo: () => false,
            redo: () => false,
          })
          s.edit.services.draftChanged()
          await s.rest()
          const there = s.device.whole('k1') !== undefined
          expect(there).toBe(n === 1 || !large)
          if (there) expect(await s.drawn()).toBe(1)
          close()
          expect(s.device.copies.size).toBe(0)
        }
        // a stroke now: a small document is there with it, a large one when its rest is over
        s.draw()
        await s.rest()
        if (large) {
          s.clock.now += 24_000
          await vi.advanceTimersByTimeAsync(30_000)
        }
        vi.useRealTimers()
        await Promise.all(s.wanted)
        expect(await s.drawn()).toBe(1)
        expect(s.device.count(BEGIN)).toBe(large ? 2 : 4)
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it('sends no more of a large document that was closed', async () => {
    const s = await start({ large: true })
    s.device.before = (command) => {
      if (command === 'mobile_parts_append') s.doc.dispose!()
    }
    s.draw()
    await s.rest()
    expect(s.device.count('mobile_parts_append')).toBe(1)
    expect(s.device.count(BEGIN)).toBe(0)
  })

  it('takes a large document to the device again after a rest, and asks for that itself', async () => {
    const s = await start({ large: true })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      s.draw()
      await s.rest()
      s.edit.services.undo()
      s.device.discard('k1')
      s.draw()
      await s.rest(5_000)
      await s.rest(2_000)
      expect(s.device.list()).toEqual([])
      expect(s.wanted).toHaveLength(0)
      // 30 s after it was begun, and not after the last change
      s.clock.now += 25_000
      await vi.advanceTimersByTimeAsync(24_999)
      expect(s.wanted).toHaveLength(0)
      await vi.advanceTimersByTimeAsync(1)
      expect(s.wanted).toHaveLength(1)
      vi.useRealTimers()
      await s.wanted[0]
      expect(s.device.count(BEGIN)).toBe(2)
      expect(await s.drawn()).toBe(1)

      s.edit.services.undo()
      s.device.discard('k1')
      s.draw()
      // the app is left: this may be the last chance
      const seen = s.leave()
      await s.write()
      expect(await s.drawn()).toBe(1)
      seen.mockRestore()

      // nobody asks for a document that was closed
      s.edit.services.undo()
      s.device.discard('k1')
      s.draw()
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      await s.rest()
      expect(vi.getTimerCount()).toBe(1)
      s.doc.dispose!()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    ['is not there any more', (device: RecoveryDevice) => device.discard('k1')],
    [
      'is shorter than it was said to be',
      (device: RecoveryDevice) => void (device.whole('k1')!.edits = new Uint8Array(3)),
    ],
  ])('is begun anew at once where it %s', async (_name, lose) => {
    const s = await start({ large: true })
    s.draw()
    await s.rest()
    lose(s.device)
    s.draw()
    await s.rest()
    expect(s.device.count(BEGIN)).toBe(2)
    expect(await s.drawn()).toBe(2)
    // soon again: the device does not keep it, and is left alone for five minutes
    lose(s.device)
    s.draw()
    await s.rest()
    await s.rest(290_000)
    expect(s.device.count(BEGIN)).toBe(2)
    await s.rest(20_000)
    expect(s.device.count(BEGIN)).toBe(3)
    expect(await s.drawn()).toBe(3)
  })

  it('is no failure where the device loses it now and then', async () => {
    const s = await start({ large: true })
    for (let n = 1; n <= 4; n++) {
      s.draw()
      await s.rest(40_000)
      expect(await s.drawn()).toBe(n)
      s.device.discard('k1')
    }
  })

  it('goes on at the same place after a piece of it did not arrive', async () => {
    const s = await start()
    s.draw()
    await s.rest()
    const before = s.device.whole('k1')!.edits
    s.draw()
    s.device.before = (command) => {
      if (command !== APPEND) return
      // a part of it is on the device, and the answer is a failure
      const copy = s.device.whole('k1')!
      copy.edits = new Uint8Array([...copy.edits, 1, 0, 0, 0, 9])
      throw new Error('no room')
    }
    await s.rest()
    expect(await s.drawn()).toBe(1)
    s.device.before = () => {}
    await s.rest(300_000)
    expect(await s.drawn()).toBe(2)
    expect(s.device.whole('k1')!.edits.subarray(0, before.length)).toEqual(before)
    expect(s.device.count(BEGIN)).toBe(1)
  })

  it('is begun anew when most of a long log is of no use any more', async () => {
    const s = await start()
    const picture = (n: number): DrawingInput => ({
      kind: 'picture',
      pageIndex: 0,
      box: [0, 0, 100, 100],
      angle: 0,
      image: `${n}`.repeat(LOG_LARGE_BYTES / 4 + 1_000),
      format: 'png',
    })
    s.draw()
    for (let n = 1; n <= 5; n++) {
      s.draw(picture(n))
      await s.rest()
      const { id } = s.edit.store.getSnapshot().drawings.at(-1)!
      s.edit.services.dispatch([{ op: 'removeDrawing', id }])
    }
    s.draw()
    expect(s.device.whole('k1')!.edits.length).toBeGreaterThan(LOG_LARGE_BYTES)
    // not while the app goes away: going on is done sooner
    const seen = s.leave()
    await s.write()
    seen.mockRestore()
    expect(s.device.count(BEGIN)).toBe(1)
    s.draw()
    await s.rest()
    expect(s.device.count(BEGIN)).toBe(2)
    expect(s.device.whole('k1')!.edits.length).toBeLessThan(10_000)
    expect(await s.drawn()).toBe(3)
  })

  it('takes what a save needs besides the edits along', async () => {
    const s = await start()
    const savedBookmarks = [
      { index: 0, title: 'mine', pageIndex: 1, top: null },
    ] as unknown as PdfRequestExtras['savedBookmarks']
    s.edit.services.setRequestExtras({ savedBookmarks })
    s.edit.services.dispatch([{ op: 'setOutline', outline: [{ title: 'New', pageIndex: 0 }] }])
    await s.rest()
    expect((await s.device.pending('k1')).extras).toMatchObject({ savedBookmarks })
  })

  it('does not come back after a save it met, and the next one comes soon', async () => {
    const s = await start()
    const save = vi.fn(async () => s.device.discard('k1'))
    const ordered = orderRecovery({
      ...createMobileClient(s.device.transport),
      saveFileBytes: save,
      recoveryDiscard: async (docKey: string) => s.device.discard(docKey),
    } as unknown as MobileClient)
    ordered.know({ sessionId: 's1', docKey: 'k1' })
    ;(s.host as { client: MobileClient }).client = ordered.client
    const copy = () => ordered.copy(s.doc, 'k1', s.write)
    s.draw()
    let saved: Promise<boolean> | null = null
    s.device.before = (command) => {
      if (command === BEGIN) saved ??= s.doc.save!(docState(), false)
    }
    s.clock.now += 2_000
    await copy()
    expect(await saved).toBe(true)
    expect(save).toHaveBeenCalledTimes(1)
    expect(s.device.copies.size).toBe(0)
    // no failure, after which it would rest for five minutes
    s.draw()
    s.clock.now += 2_000
    await copy()
    expect(await s.drawn()).toBe(1)
    expect(s.device.whole('k1')!.document).toEqual(s.edit.getModel().originalBytes)
  })

  it.each([false, true])(
    'does not come back after a deletion it met, and the next one comes soon (large: %s)',
    async (large) => {
      const s = await start({ large })
      const ordered = orderRecovery({
        ...createMobileClient(s.device.transport),
        recoveryDiscard: async (docKey: string) => s.device.discard(docKey),
      } as unknown as MobileClient)
      ;(s.host as { client: MobileClient }).client = ordered.client
      const copy = () => ordered.copy(s.doc, 'k1', s.write)
      let deleted: Promise<unknown> | null = null
      s.device.before = (command) => {
        if (command === BEGIN) deleted ??= ordered.client.recoveryDiscard('k1')
      }
      s.draw()
      s.clock.now += 2_000
      await copy()
      await deleted
      expect(s.device.copies.size).toBe(0)
      s.draw()
      s.clock.now += 2_000
      await copy()
      expect(await s.drawn()).toBe(2)
    },
  )

  it('gives a restored document its edits, and is not made again until something changes', async () => {
    const first = await start()
    first.draw()
    first.draw()
    await first.rest()
    const pending = await first.device.pending('k1')
    const s = await start({ pending })
    expect(s.edit.store.getSnapshot()).toEqual(first.edit.store.getSnapshot())
    expect(s.edit.store.canUndo()).toBe(false)
    expect(s.edit.services.hasPendingEdits()).toBe(true)
    await s.rest(60_000)
    s.leave()
    await s.write()
    expect(s.device.asked).toEqual([])
    s.draw()
    await s.write()
    expect(await s.drawn()).toBe(3)
    // the person takes everything out: the copy says so
    for (const { id } of s.edit.store.getSnapshot().drawings)
      s.edit.services.dispatch([{ op: 'removeDrawing', id }])
    await s.write()
    expect(await s.drawn()).toBe(0)
  })
})
