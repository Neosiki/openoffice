// Listening to a recording goes from page to page with the strokes, until the person turns the
// page by hand; going back in the recording takes it up again, also on the page it was at.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DrawingInput, RecordingInput } from '../../pdf/src/shared/ipc'
import { endSoundTurn } from '../src/renderer/editors/pdf/edit/soundTurn'
import { resetVoiceService } from '../src/renderer/editors/voice/host/service'
import { translateMobile } from '../src/renderer/i18n/strings'
import {
  click,
  docState,
  mountStudy,
  openStudy,
  q,
  settle,
  setUpStudy,
  tearDownStudy,
  textPdf,
  until,
} from './helpers/pdfStudy'

vi.mock('../src/renderer/editors/voice/released', () => ({ hasVoiceNotes: true }))
vi.setConfig({ testTimeout: 60_000 })

const SOUND = new Uint8Array(
  readFileSync(
    join(__dirname, '../../../packages/voice-recorder/native/core/tests/fixtures/other.opus'),
  ),
)
const recording: RecordingInput = {
  id: 'a',
  name: 'Lecture',
  createdMs: Date.UTC(2026, 11, 25, 5, 0),
  durationMs: 10_000,
  fileName: 'a.opus',
  mime: 'audio/ogg',
  bytes: SOUND,
}
const stroke = (pageIndex: number, y: number, ms: number): DrawingInput => ({
  kind: 'ink',
  tool: 'ballpoint',
  pageIndex,
  color: [0, 0, 1],
  width: 2,
  paths: [[40, y, 90, y + 10, 140, y]],
  recording: 'a',
  times: [ms],
})

let audio: HTMLMediaElement | null
beforeEach(() => {
  audio = null
  vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- the element is asked for later
    audio = this
    if (this.src) queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata')))
  })
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
  URL.createObjectURL = () => 'blob:piece'
  URL.revokeObjectURL = () => {}
  // jsdom gives no element a size: without one the viewer lays out no page
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(800)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(700)
  resetVoiceService()
  setUpStudy()
})
afterEach(async () => {
  await tearDownStudy()
  endSoundTurn()
  resetVoiceService()
})

const scroller = () => q('pdf-scroll')!
/** The player says that it is at `ms` now. */
async function playsAt(ms: number) {
  // the player looks at it in every frame
  audio!.currentTime = ms / 1000
  await settle(80)
}
/** A finger moves the pages, some time after they moved by themselves. */
async function turnsTo(top: number) {
  await settle(650)
  await act(async () => {
    scroller().scrollTop = top
    scroller().dispatchEvent(new Event('scroll'))
  })
  await settle(50)
}

describe('the pages while a recording is listened to', () => {
  it('follow the strokes, stay where a finger put them, and follow again from an earlier time', async () => {
    const pages = ['One', 'Two', 'Three', 'Four', 'Five', 'Six']
    const first = await openStudy(await textPdf(pages))
    const ops = [
      { op: 'addRecording' as const, recording },
      // three on the last page: the last two are written on the page that is already there
      ...[
        stroke(0, 400, 1_000),
        stroke(5, 400, 3_000),
        stroke(5, 300, 5_000),
        stroke(5, 200, 7_000),
      ].map((drawing) => ({ op: 'addDrawing' as const, drawing })),
    ]
    expect(first.edit.services.dispatch(ops).failures).toEqual([])
    expect(await first.doc.save!(docState(), false)).toBe(true)

    const { doc } = await openStudy(first.saved.at(-1)!)
    mountStudy(doc, 'view')
    await click('editor-more-btn')
    const row = () =>
      [...document.querySelectorAll<HTMLButtonElement>('button')].find(
        (b) => b.textContent === translateMobile('ko', 'pdfRecordListen'),
      )
    await until(() => expect(row()).toBeTruthy())
    await act(async () => row()!.click())
    await until(() => expect(q('pdf-listened-0')?.querySelector('canvas')).toBeTruthy())
    expect(scroller().scrollTop).toBeLessThan(10)

    await playsAt(3_200)
    const last = scroller().scrollTop
    expect(last).toBeGreaterThan(1_000)

    // turned by hand: the next stroke does not take the page away
    await turnsTo(0)
    await playsAt(5_200)
    expect(scroller().scrollTop).toBe(0)

    // back to an earlier time of that same page: it is shown again
    await playsAt(3_300)
    expect(scroller().scrollTop).toBe(last)
  })
})
