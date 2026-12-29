// Recording while a PDF is written on: strokes get their time, the sound goes into the document
// when it ends, and the recorder's copy goes only once a saved file holds it.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SavedInkRead } from '../../pdf/src/shared/saved-annots'
import { getPdfEngine } from '../src/renderer/editors/pdf/engine'
import {
  documentRecorderOf,
  type DocumentRecorder,
} from '../src/renderer/editors/pdf/features/recording'
import { RecordingWindow } from '../src/renderer/editors/pdf/features/recording/RecordingViews'
import { resetVoiceService, voiceService } from '../src/renderer/editors/voice/host/service'
import { translateMobile, type MobileStringKey } from '../src/renderer/i18n/strings'
import {
  click,
  docState,
  mount,
  mountStudy,
  openStudy,
  penStroke,
  q,
  setUpStudy,
  settle,
  tearDownStudy,
  textPdf,
  until,
} from './helpers/pdfStudy'
import type { VoicePhone } from './helpers/voicePhone'

vi.mock('../src/renderer/editors/voice/released', () => ({ hasVoiceNotes: true }))
vi.setConfig({ testTimeout: 60_000 })

const ko = (key: MobileStringKey, params?: Record<string, string>) =>
  translateMobile('ko', key, params)
const SOUND = new Uint8Array(
  readFileSync(
    join(__dirname, '../../../packages/voice-recorder/native/core/tests/fixtures/other.opus'),
  ),
)

/** Where its third page begins */
const HEAD = Buffer.from(SOUND).indexOf('OggS', Buffer.from(SOUND).indexOf('OggS', 1) + 1)

/** The phone leaves a sound that can be read. */
function realSound(phone: VoicePhone): void {
  const finish = phone.finish.bind(phone)
  phone.finish = (reason) => {
    const path = `voice/sessions/${phone.session}/audio/0001.opus`
    finish(reason)
    // without any sound the file has only its two head pages
    const isEmpty = phone.files.get(path)!.length === 100
    phone.files.set(path, isEmpty ? SOUND.slice(0, HEAD) : SOUND)
  }
}

async function open() {
  const study = await openStudy(await textPdf(['One', 'Two']))
  realSound(study.phone)
  const recorder = documentRecorderOf(study.edit.services)!
  return { ...study, recorder }
}
const begin = async (recorder: DocumentRecorder) => {
  await recorder.begin('ko')
  await settle()
}
const recordings = (study: Awaited<ReturnType<typeof open>>) =>
  study.edit.store.getSnapshot().recordings?.added ?? []
const over = (study: Awaited<ReturnType<typeof open>>) =>
  until(() => expect(study.recorder.getPhase().state).toBe('off'))

beforeEach(() => {
  resetVoiceService()
  setUpStudy()
})
afterEach(async () => {
  await tearDownStudy()
  resetVoiceService()
})

describe('recording while writing', () => {
  it('gives a stroke the time at which the pen went down, and keeps both in the file', async () => {
    const study = await open()
    const { doc, edit, phone, recorder, saved, toasts } = study
    mountStudy(doc, 'edit')
    await click('pdf-ink-preset-0')
    const layer = () => q('pdf-ink-write-layer-0')!
    penStroke(layer(), [
      [40, 60],
      [90, 90],
      [140, 60],
    ])
    await begin(recorder)
    phone.record(5_000)
    await settle()
    penStroke(
      layer(),
      [
        [40, 160],
        [90, 190],
        [140, 160],
      ],
      () => phone.record(9_000),
    )
    const [before, during] = edit.store.getSnapshot().drawings.map(({ input }) => input)
    expect(before).not.toHaveProperty('recording')
    const id = phone.session!
    expect(during).toMatchObject({ kind: 'ink', recording: id })
    const [ms] = (during as { times: number[] }).times
    expect(ms).toBeGreaterThanOrEqual(5_000)
    expect(ms).toBeLessThan(9_000)

    // saved while it runs: the ink goes into the file, the recording goes on
    expect(await doc.save!(docState(), false)).toBe(true)
    expect(recorder.getPhase().state).toBe('recording')
    expect(recordings(study)).toEqual([])

    await recorder.send({ type: 'finish' })
    await over(study)
    await until(() => expect(recordings(study)).toHaveLength(1))
    expect(recordings(study)[0]).toMatchObject({ id, mime: 'audio/ogg' })
    expect(toasts.at(-1)!.message).toMatch(/^녹음을 문서에 넣었습니다 · \d+:\d\d, [\d.]+[KM]B$/)
    // until it is in a file the recorder keeps its own
    expect(phone.folders).toEqual([id])

    expect(await doc.save!(docState(), false)).toBe(true)
    await until(() => expect(phone.folders).toEqual([]))
    const file = saved.at(-1)!
    const parts = await getPdfEngine().readStudyParts(file)
    expect(parts.recordings).toMatchObject([{ id }])
    expect(await getPdfEngine().readRecordingSound(file, id)).toEqual(SOUND)
    const [page] = await getPdfEngine().readSavedAnnots(file, [0])
    const timed = page!.annots.filter((a): a is SavedInkRead => a.type === 'ink' && !!a.recording)
    expect(timed.map(({ recording, times }) => ({ recording, times }))).toEqual([
      { recording: id, times: [ms] },
    ])
  })

  it('comes out with one undo, and its copy goes when the document is closed', async () => {
    const study = await open()
    await begin(study.recorder)
    study.phone.record(3_000)
    await study.recorder.send({ type: 'finish' })
    await until(() => expect(recordings(study)).toHaveLength(1))
    expect(study.edit.services.undo()).toBe(true)
    expect(recordings(study)).toEqual([])
    expect(study.phone.folders).toHaveLength(1)
    study.doc.dispose!()
    await until(() => expect(study.phone.folders).toEqual([]))
  })

  it('waits for a save under way', async () => {
    const study = await open()
    const { edit, recorder, phone } = study
    await begin(recorder)
    phone.record(3_000)
    edit.services.dispatch([{ op: 'rotatePages', pages: [0], dir: 90 }])
    expect(edit.store.hasEdits()).toBe(true)
    const engine = getPdfEngine()
    let write = () => {}
    const { saveBytes } = engine
    vi.spyOn(engine, 'saveBytes').mockImplementation(async (...args) => {
      await new Promise<void>((go) => (write = go))
      return saveBytes.apply(engine, args)
    })
    const save = study.doc.save!(docState(), false)
    await settle()
    await recorder.send({ type: 'finish' })
    await over(study)
    expect(recordings(study)).toEqual([])
    write()
    expect(await save).toBe(true)
    await until(() => expect(recordings(study)).toHaveLength(1))
    // the save that ended did not hold it
    expect(phone.folders).toHaveLength(1)
  })

  it('leaves the sound to the voice notes when a copy was made without the notes', async () => {
    const study = await open()
    const { doc, edit, recorder, phone } = study
    await begin(recorder)
    phone.record(3_000)
    await recorder.send({ type: 'finish' })
    await until(() => expect(recordings(study)).toHaveLength(1))
    edit.setAnnotationPrompt(async () => 'strip')
    expect(await doc.save!(docState(), true)).toBe(true)
    doc.dispose!()
    await settle(100)
    expect(phone.folders).toHaveLength(1)
  })

  it('is finished before the document is left, and is then an unsaved change', async () => {
    const study = await open()
    const onBack = vi.fn(() => expect(recordings(study)).toHaveLength(1))
    mountStudy(study.doc, 'edit', onBack)
    await begin(study.recorder)
    study.phone.record(3_000)
    const { leaving } = study.doc
    leaving.before(onBack)()
    await until(() => expect(onBack).toHaveBeenCalledTimes(1))
    expect(study.dirty.at(-1)).toBe(true)
    expect(study.phone.session).toBeNull()
    // nothing runs any more: the next time goes at once
    expect(leaving.run()).toBeNull()
  })

  /** The phone asks for the microphone, and answers when it is told to. */
  function asking(phone: VoicePhone) {
    const { invoke } = phone.transport
    const waits: ((allowed: boolean) => void)[] = []
    phone.transport.invoke = async <T,>(command: string, args?: Record<string, unknown>) => {
      if (command === 'mobile_voice_begin' && !(await new Promise((done) => waits.push(done))))
        throw 'not-allowed'
      return invoke<T>(command, args)
    }
    return waits
  }

  it('is left at once while the phone still asks for the microphone, and records nothing', async () => {
    const study = await open()
    const { doc, recorder, phone, toasts } = study
    const waits = asking(phone)
    const onBack = vi.fn()
    mountStudy(doc, 'edit', onBack)
    void recorder.begin('ko')
    await until(() => expect(waits).toHaveLength(1))
    expect(recorder.getPhase().state).toBe('starting')
    doc.leaving.before(onBack)()
    expect(onBack).toHaveBeenCalledTimes(1)
    expect(recorder.getPhase().state).toBe('off')

    // allowed afterwards, and wanted again in between: only the second one records
    const again = recorder.begin('ko')
    await settle()
    expect(waits).toHaveLength(1)
    waits[0]!(true)
    await until(() => expect(waits).toHaveLength(2))
    expect(phone.session).toBeNull()
    expect(phone.folders).toHaveLength(1)
    waits[1]!(true)
    await again
    await until(() => expect(recorder.getPhase().state).toBe('recording'))
    expect(phone.folders).toEqual([phone.session])
    expect(toasts).toEqual([])
  })

  it('takes a start back when the document is closed, and before its parts have loaded', async () => {
    const study = await open()
    const { doc, recorder, phone, toasts } = study
    const waits = asking(phone)
    // Back in the very moment of the press
    void recorder.begin('ko')
    expect(doc.leaving.run()).toBeNull()
    expect(recorder.getPhase().state).toBe('off')
    await settle(100)
    expect(waits).toHaveLength(0)

    void recorder.begin('ko')
    await until(() => expect(waits).toHaveLength(1))
    expect(doc.leaving.run()).toBeNull()
    doc.dispose!()
    waits[0]!(true)
    await until(() => expect(phone.folders).toEqual([]))
    expect(phone.session).toBeNull()
    expect(toasts).toEqual([])
  })

  it('says nothing of a refusal that comes after the document was left', async () => {
    const { doc, recorder, phone, toasts } = await open()
    const waits = asking(phone)
    void recorder.begin('ko')
    await until(() => expect(waits).toHaveLength(1))
    expect(doc.leaving.run()).toBeNull()
    waits[0]!(false)
    await until(() => expect(phone.folders).toEqual([]))
    await settle(100)
    expect(toasts).toEqual([])
  })
})

describe('what the person is told', () => {
  it('has its button and its window in the handwriting bar', async () => {
    const study = await open()
    const { phone, doc } = study
    mountStudy(doc, 'edit')
    const button = async () => {
      if (!q('pdf-ink-record')) await click('pdf-ink-expand')
      await click('pdf-ink-record')
    }
    const seen: string[] = []
    study.recorder.subscribe(() => seen.push(study.recorder.getPhase().state))
    await button()
    // it answers the press before the recorder does, and a second press begins nothing
    expect(seen[0]).toBe('starting')
    await until(() => expect(phone.session).not.toBeNull())
    expect(phone.calls.filter((c) => c.command === 'mobile_voice_begin')).toHaveLength(1)
    // the notices of the phone speak the app's language, also where no voice note was ever opened
    const begun = phone.calls.find((c) => c.command === 'mobile_voice_begin')!.args
    expect(begun.what).toMatchObject({ language: 'ko' })
    expect(q('pdf-record')).toBeNull()
    phone.record(724_000)
    await until(() => expect(q('pdf-ink-record')?.textContent).toContain('12:04'))
    await button()
    expect(q('pdf-record')!.textContent).toContain('12:04')
    await click('pdf-record-finish')
    await until(() => expect(recordings(study)).toHaveLength(1))
    await until(() => expect(q('pdf-record')).toBeNull())
  })

  it('says why it does not begin, and how to allow the microphone', async () => {
    const { phone, recorder, toasts } = await open()
    phone.refuse.set('mobile_voice_begin', 'not-allowed')
    await begin(recorder)
    expect(toasts.at(-1)).toMatchObject({
      message: ko('voiceFailNotAllowed'),
      tone: 'error',
      action: { label: ko('voiceOpenSettings') },
    })
    toasts.at(-1)!.action!.onPress()
    expect(phone.calls.at(-1)!.command).toBe('mobile_voice_open_settings')
    expect(recorder.getPhase().state).toBe('off')
  })

  it('does not begin while a voice note is recorded', async () => {
    const { phone, recorder, toasts, host } = await open()
    const service = voiceService(host.client.transport)
    const note = await service.desk.begin(service.newRecording('auto'), null)
    await begin(recorder)
    expect(toasts.at(-1)!.message).toBe(ko('pdfRecordBusy'))
    expect(phone.session).toBe(note)
  })

  it('says why it ended by itself, and that nothing came in', async () => {
    const study = await open()
    await begin(study.recorder)
    study.phone.record(3_000)
    study.phone.finish('disk')
    await until(() => expect(recordings(study)).toHaveLength(1))
    expect(study.toasts.at(-1)!.message).toContain(`${ko('voiceEndedDisk')} 녹음을 문서에`)
    await over(study)
    await begin(study.recorder)
    await study.recorder.send({ type: 'finish' })
    await until(() => expect(study.toasts.at(-1)!.message).toBe(ko('voiceNothingRecorded')))
    expect(recordings(study)).toHaveLength(1)
  })

  it('pauses, goes on and ends from its window', async () => {
    const study = await open()
    const { recorder, phone } = study
    await begin(recorder)
    mount(<RecordingWindow recorder={recorder} t={ko as never} />)
    phone.record(724_000)
    await until(() => expect(q('pdf-record-time')!.textContent).toBe('12:04'))
    expect(q('pdf-record')!.textContent).toContain(ko('pdfRecordHint'))
    await click('pdf-record-pause')
    await until(() => expect(q('pdf-record-pause')!.textContent).toBe(ko('voiceResume')))
    expect(phone.status!.state).toBe('paused')
    await click('pdf-record-pause')
    await until(() => expect(q('pdf-record-pause')!.textContent).toBe(ko('pdfRecordPause')))
    await click('pdf-record-finish')
    await until(() => expect(recordings(study)).toHaveLength(1))
  })

  it('stands over the pages while the document is only looked at', async () => {
    const study = await open()
    const { recorder, phone, doc } = study
    const screen = mountStudy(doc, 'edit')
    await begin(recorder)
    phone.record(61_000)
    await settle()
    expect(q('pdf-record-line')).toBeNull()
    screen.to('view')
    await until(() => expect(q('pdf-record-line')!.textContent).toContain('녹음 중 01:01'))
    await click('pdf-record-line-finish')
    await until(() => expect(recordings(study)).toHaveLength(1))
    await until(() => expect(q('pdf-record-line')).toBeNull())
  })

  it('asks after a break in both modes, and drops what followed it', async () => {
    const study = await open()
    const { recorder, phone, doc } = study
    mountStudy(doc, 'edit')
    await begin(recorder)
    phone.record(60_000)
    phone.notify({
      type: 'ask-after-break',
      confirmFromMs: 60_000,
      reason: 'call',
      lengthMs: 30_000,
    })
    phone.record(70_000, { confirmFromMs: 60_000, state: 'asking' })
    await until(() => expect(q('voice-ask')).toBeTruthy())
    const keep = [...document.querySelectorAll('button')].find(
      (b) => b.textContent === ko('voiceKeepRecording'),
    )!
    keep.click()
    await until(() => expect(q('voice-ask')).toBeNull())
    expect(phone.calls.filter((c) => c.command === 'mobile_voice_send').at(-1)!.args).toEqual({
      request: { type: 'keep-recording', confirmFromMs: 60_000 },
    })
  })
})
