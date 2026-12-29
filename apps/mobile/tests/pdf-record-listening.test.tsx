// Listening to a recording of a PDF: where it is offered, how its sound gets to the player, and
// the strokes that come as they were written.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DrawingInput, RecordingInput } from '../../pdf/src/shared/ipc'
import { getPdfEngine } from '../src/renderer/editors/pdf/engine'
import { endSoundTurn, takeSoundTurn } from '../src/renderer/editors/pdf/edit/soundTurn'
import {
  listenedPages,
  shownInk,
  strokeTimes,
} from '../src/renderer/editors/pdf/features/recording/heardInk'
import { recordingsNow } from '../src/renderer/editors/pdf/features/recording/recordings'
import type { InkStrokeItem } from '../src/renderer/editors/pdf/features/ink/layer'
import { resetVoiceService, voiceService } from '../src/renderer/editors/voice/host/service'
import { setPdfLook } from '../src/renderer/editors/pdf/view/look/lookPrefs'
import { translateMobile, type MobileStringKey } from '../src/renderer/i18n/strings'
import { Player } from '../../voice/src/renderer/player/player'
import { packed } from './helpers/packedPdf'
import {
  click,
  docState,
  mountStudy,
  openStudy,
  q,
  setUpStudy,
  settle,
  tearDownStudy,
  textPdf,
  until,
} from './helpers/pdfStudy'

vi.mock('../src/renderer/editors/voice/released', () => ({ hasVoiceNotes: true }))
vi.setConfig({ testTimeout: 60_000 })

const ko = (key: MobileStringKey) => translateMobile('ko', key)
const SOUND = new Uint8Array(
  readFileSync(
    join(__dirname, '../../../packages/voice-recorder/native/core/tests/fixtures/other.opus'),
  ),
)
const recording = (id: string, name = `Lecture ${id}`): RecordingInput => ({
  id,
  name,
  createdMs: Date.UTC(2026, 11, 25, 5, 0),
  durationMs: 10_000,
  fileName: `${id}.opus`,
  mime: 'audio/ogg',
  bytes: SOUND,
})
const stroke = (y: number, ms?: number, id = 'a', pageIndex = 0): DrawingInput => ({
  kind: 'ink',
  tool: 'ballpoint',
  pageIndex,
  color: [0, 0, 1],
  width: 2,
  paths: [[40, y, 90, y + 10, 140, y]],
  ...(ms === undefined ? {} : { recording: id, times: [ms] }),
})

/** The media element of jsdom plays nothing: this one says that it does. */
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
  resetVoiceService()
  setUpStudy()
})
afterEach(async () => {
  await tearDownStudy()
  endSoundTurn()
  resetVoiceService()
})

/** A saved PDF with these recordings and strokes. */
async function savedPdf(recordings: RecordingInput[], strokes: DrawingInput[]) {
  const study = await openStudy(await textPdf(['One', 'Two']))
  const ops = [
    ...recordings.map((r) => ({ op: 'addRecording', recording: r })),
    ...strokes.map((drawing) => ({ op: 'addDrawing', drawing })),
  ]
  if (ops.length > 0) {
    expect(study.edit.services.dispatch(ops).failures).toEqual([])
    expect(await study.doc.save!(docState(), false)).toBe(true)
    return study.saved.at(-1)!
  }
  return textPdf(['One', 'Two'])
}
const openMore = () => click('editor-more-btn')
const listenRow = () =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent === ko('pdfRecordListen'),
  )
async function startListening() {
  await openMore()
  await until(() => expect(listenRow()).toBeTruthy())
  await act(async () => listenRow()!.click())
}

describe('listening to a recording', () => {
  it('is offered only for a file with a recording, and reads no other', async () => {
    const plain = await openStudy(await savedPdf([], []))
    const read = vi.spyOn(getPdfEngine(), 'readStudyParts')
    mountStudy(plain.doc, 'view')
    await settle(600)
    await openMore()
    expect(listenRow()).toBeUndefined()
    expect(read).not.toHaveBeenCalled()
  })

  it('is offered for a file that was compressed since', async () => {
    const { doc } = await openStudy(await packed(await savedPdf([recording('a')], [])))
    mountStudy(doc, 'view')
    await startListening()
    await until(() => expect(q('pdf-listen-bar')?.textContent).toContain('00:10'))
  })

  it('puts the sound where the phone reads it, plays it, and deletes it at the end', async () => {
    const { doc, phone } = await openStudy(await savedPdf([recording('a')], []))
    mountStudy(doc, 'view')
    await startListening()
    await until(() => expect(q('pdf-listen-play')?.hasAttribute('disabled')).toBe(false))
    const built = [...phone.files].filter(([path]) => path.startsWith('voice/build/'))
    expect(built.map(([, bytes]) => bytes)).toEqual([SOUND])
    await until(() =>
      expect(phone.calls.some((c) => c.command === 'mobile_voice_sound')).toBe(true),
    )
    expect(phone.calls.find((c) => c.command === 'mobile_voice_sound')!.args).toMatchObject({
      file: built[0]![0],
      fromMs: 0,
      toMs: 10_000,
    })
    expect(q('pdf-listen-bar')!.textContent).toContain('00:10')
    // it plays at once
    expect(q('pdf-listen-play')!.title).toBe(ko('voicePauseSound'))
    await click('pdf-listen-close')
    await until(() => expect(q('pdf-listen-bar')).toBeNull())
    expect([...phone.files.keys()].filter((p) => p.startsWith('voice/build/'))).toEqual([])
  })

  it('shows a list when there are several, and renames and deletes there', async () => {
    const bytes = await savedPdf([recording('a'), recording('b')], [])
    const { doc, edit, toasts, saved } = await openStudy(bytes)
    mountStudy(doc, 'view')
    await startListening()
    await until(() => expect(q('pdf-recording-a')).toBeTruthy())
    expect(q('pdf-listen-bar')).toBeNull()

    await click('pdf-recording-more-a')
    await click('pdf-recording-rename')
    const name = q('pdf-recording-name') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        name,
        'Week 1',
      )
      name.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click('pdf-recording-name-save')
    expect(q('pdf-recording-a')!.textContent).toContain('Week 1')

    await click('pdf-recording-more-b')
    await click('pdf-recording-delete')
    expect(q('pdf-recording-b')).toBeNull()
    expect(toasts.at(-1)!.message).toBe(ko('pdfRecordDeleted'))
    await act(async () => toasts.at(-1)!.action!.onPress())
    expect(q('pdf-recording-b')).toBeTruthy()
    await click('pdf-recording-more-b')
    await click('pdf-recording-delete')
    expect(await doc.save!(docState(), false)).toBe(true)
    const { recordings } = await getPdfEngine().readStudyParts(saved.at(-1)!)
    expect(recordings.map(({ id, name }) => ({ id, name }))).toEqual([{ id: 'a', name: 'Week 1' }])
    expect(edit.store.hasEdits()).toBe(false)
  })

  it('ends with Back, and leaves the document only when that is pressed again', async () => {
    const { doc, phone } = await openStudy(await savedPdf([recording('a')], []))
    mountStudy(doc, 'view')
    await startListening()
    await until(() => expect(q('pdf-listen-play')?.hasAttribute('disabled')).toBe(false))
    await act(async () => window.dispatchEvent(new PopStateEvent('popstate')))
    await until(() => expect(q('pdf-listen-bar')).toBeNull())
    expect(q('pdf-stage')).not.toBeNull()
    expect([...phone.files.keys()].filter((p) => p.startsWith('voice/build/'))).toEqual([])
  })

  it('leads to the list while one is listened to, also when it is the only one', async () => {
    const { doc, phone } = await openStudy(await savedPdf([recording('a')], []))
    mountStudy(doc, 'view')
    await startListening()
    await until(() => expect(q('pdf-listen-play')?.hasAttribute('disabled')).toBe(false))
    await openMore()
    expect(listenRow()).toBeUndefined()
    await click('editor-more-pdfListen')
    await until(() => expect(q('pdf-recording-a')).toBeTruthy())
    expect(q('pdf-listen-bar')).toBeTruthy()
    // what sounds is deleted: the bar goes with it, and its file too
    await click('pdf-recording-more-a')
    await click('pdf-recording-delete')
    await until(() => expect(q('pdf-listen-bar')).toBeNull())
    expect([...phone.files.keys()].filter((p) => p.startsWith('voice/build/'))).toEqual([])
  })

  it('is only listened to in the text without the pages, and has its strokes on the pages again', async () => {
    const { doc } = await openStudy(await savedPdf([recording('a')], [stroke(400, 2_000)]))
    act(() => setPdfLook({ view: 'text' }))
    try {
      mountStudy(doc, 'view')
      await startListening()
      await until(() => expect(q('pdf-listen-play')?.hasAttribute('disabled')).toBe(false))
      expect(q('pdf-listened-0')).toBeNull()
      expect(q('pdf-scroll')).toBeNull()
      await act(async () => setPdfLook({ view: 'pages' }))
      await until(() => expect(q('pdf-listened-0')).not.toBeNull())
      expect(q('pdf-listen-bar')).not.toBeNull()
    } finally {
      act(() => setPdfLook({ view: 'pages' }))
    }
  })

  it('does not begin while something is recorded, and ends what sounds', async () => {
    const { doc, phone, toasts, host } = await openStudy(await savedPdf([recording('a')], []))
    const aloud = vi.fn()
    takeSoundTurn(aloud)
    const service = voiceService(host.client.transport)
    await service.desk.begin(service.newRecording('auto'), null)
    mountStudy(doc, 'view')
    await startListening()
    await until(() => expect(toasts.at(-1)?.message).toBe(ko('voiceNotWhileRecording')))
    expect(q('pdf-listen-bar')).toBeNull()
    expect(aloud).not.toHaveBeenCalled()
    phone.finish()
    await service.desk.look()
    await startListening()
    await until(() => expect(q('pdf-listen-bar')).toBeTruthy())
    expect(aloud).toHaveBeenCalledTimes(1)
    await act(async () => endSoundTurn())
    expect(q('pdf-listen-bar')).toBeNull()
  })

  it('draws the strokes of the recording itself, and gives them back', async () => {
    const bytes = await savedPdf(
      [recording('a')],
      [stroke(400, 2_000), stroke(300, 6_000), stroke(200)],
    )
    const { doc } = await openStudy(bytes)
    const screen = mountStudy(doc, 'view')
    const hidden = () =>
      document
        .querySelector('.m-pdf-page-content[data-hidden-annots]')
        ?.getAttribute('data-hidden-annots') ?? ''
    expect(hidden()).toBe('')
    await startListening()
    await until(() => expect(hidden().split(' ').filter(Boolean).length).toBeGreaterThan(0))
    expect(q('pdf-listened-0')!.querySelector('canvas')).toBeTruthy()
    // writing again ends it
    screen.to('edit')
    await until(() => expect(q('pdf-listen-bar')).toBeNull())
    expect(hidden()).toBe('')
  })

  it('goes to where a tapped stroke was written, two seconds before', async () => {
    const bytes = await savedPdf([recording('a')], [stroke(400, 2_000), stroke(300, 6_000)])
    const { doc } = await openStudy(bytes)
    mountStudy(doc, 'view')
    await startListening()
    await until(() => expect(q('pdf-listened-0')?.querySelector('canvas')).toBeTruthy())
    const box = q('pdf-listened-0')!.closest('.m-pdf-page') as HTMLElement
    const scale = parseFloat(box.style.width || String(box.offsetWidth)) / 400
    const tap = (x: number, y: number) =>
      act(async () => {
        box.dispatchEvent(
          new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            clientX: x * scale,
            clientY: (500 - y) * scale,
          }),
        )
      })
    await tap(90, 310)
    await until(() => expect(q('pdf-listen-now')!.textContent).toBe('00:04'))
    expect(audio!.currentTime).toBeCloseTo(4)
    await tap(90, 120)
    expect(q('pdf-listen-now')!.textContent).toBe('00:04')
  })
})

describe('the strokes at a time of the recording', () => {
  const item = (key: string, ms: number | null, extra: Partial<InkStrokeItem> = {}) =>
    ({
      key,
      pageIndex: 0,
      source: 'saved',
      saved: { objNum: Number(key.split('/')[0]!.slice(1)), pageIndex: 0 },
      painter: 'page',
      kind: 'ink',
      points: [0, 0, 1, 1],
      ...(ms === null ? {} : { recorded: { id: 'a', ms } }),
      ...extra,
    }) as unknown as InkStrokeItem
  const items = [item('s1/0', 1_000), item('s1/1', 3_000), item('s2/0', null), item('s3/0', 5_000)]

  it('takes whole annotations off the page, and unsaved ones off the drawing layer', () => {
    const own = item('d9/0', 4_000, { saved: undefined, painter: 'canvas', source: 'pending' })
    const mixed = item('s1/2', null)
    const { pages, hiddenAnnotIds, keys, timed } = listenedPages([...items, mixed, own], 'a')
    expect(hiddenAnnotIds).toEqual(new Map([[0, ['1R', '3R']]]))
    expect(pages.get(0)!.map(({ key }) => key)).toEqual(['s1/0', 's1/1', 's3/0', 's1/2', 'd9/0'])
    expect([...keys]).toEqual(['d9/0'])
    expect(timed).toHaveLength(4)
  })

  it('adds what is written now to the end, and begins anew when it goes back', () => {
    const at0 = shownInk(null, items, 'a', 0)
    expect(at0.list.map(({ opacity }) => opacity)).toEqual([0.25, 0.25, undefined, 0.25])
    const at3 = shownInk(at0, items, 'a', 3_000)
    expect(at3.list.slice(0, 4)).toEqual(at0.list)
    expect(at3.list.slice(4)).toEqual([items[0], items[1]])
    expect(shownInk(at3, items, 'a', 3_500).list).toBe(at3.list)
    const back = shownInk(at3, items, 'a', 2_000)
    expect(back.list.map(({ opacity }) => opacity)).toEqual([undefined, 0.25, undefined, 0.25])
    // a marker lets its faint self through
    const marker = [item('s4/0', 1_000, { opacity: 0.4 })]
    const later = shownInk(shownInk(null, marker, 'a', 0), marker, 'a', 1_000)
    expect(later.list).toEqual(marker)
  })

  it('is told at the strokes only', () => {
    const player = new Player([], 10_000)
    const times = strokeTimes(player, items, 'a')
    const heard: number[] = []
    times.subscribe(() => heard.push(times.getMs()))
    for (const ms of [500, 900, 1_000, 1_016, 2_999, 3_010, 4_000, 9_000, 2_000, 2_500]) {
      player.seek(ms)
    }
    expect(heard).toEqual([1_000, 3_010, 9_000, 2_000])
    times.stop()
    player.seek(0)
    expect(heard).toHaveLength(4)
  })

  it('lists the recordings with the unsaved changes on top', () => {
    const { bytes: _, fileName: _f, mime: _m, ...a } = recording('a')
    const edits = {
      recordings: {
        added: [recording('c')],
        removed: ['b'],
        renamed: [{ id: 'a', name: 'New' }],
      },
    }
    expect(recordingsNow(edits, [a, { ...a, id: 'b' }]).map(({ id, name }) => [id, name])).toEqual([
      ['a', 'New'],
      ['c', 'Lecture c'],
    ])
  })
})
