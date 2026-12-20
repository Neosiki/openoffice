import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bytesSource, openNote, type OpenedNote } from '@genoffice/voice-note'
import { createMobileClient } from '@genoffice/mobile-bridge/transport'
import { MobileApp } from '../src/renderer/App'
import { resetVoiceService } from '../src/renderer/editors/voice/host/service'
import { SYSTEM_BACK } from '../src/renderer/shell/backStack'
import { pressNewDocument } from './helpers/homeEntry'
import { SAID, VoicePhone } from './helpers/voicePhone'

// Voice notes in the whole app: from [+] to a saved note, with a phone in memory.
vi.mock('../src/renderer/editors/voice/released', () => ({ hasVoiceNotes: true }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let phone: VoicePhone
const mounts: { div: HTMLElement; root: Root }[] = []
const settle = (ms = 60) => act(() => new Promise<void>((done) => setTimeout(done, ms)))

async function until(what: () => unknown, ms = 4_000): Promise<void> {
  for (const end = Date.now() + ms; ;) {
    try {
      if (what()) return
    } catch (error) {
      if (Date.now() > end) throw error
    }
    if (Date.now() > end) throw new Error(`it did not come: ${what}\n${text().slice(0, 600)}`)
    await settle(20)
  }
}

const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const text = () => document.body.textContent ?? ''
const buttons = () => [...document.querySelectorAll<HTMLButtonElement>('button')]
const named = (name: string) => buttons().find((button) => button.textContent === name)
const command = (name: string) => phone.calls.filter(({ command }) => command === name)

async function press(target: string | Element | null | undefined): Promise<void> {
  const element = typeof target === 'string' ? (byId(target) ?? named(target)) : target
  expect(element, String(target)).toBeTruthy()
  await act(async () => {
    ;(element as HTMLElement).click()
  })
  await settle(20)
}

async function type(id: string, value: string, enter = true): Promise<void> {
  const input = byId(id) as HTMLInputElement
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    set.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  if (!enter) return
  await act(async () => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
}

/** The app as it begins; a second call is the app begun anew on the same phone. */
async function openApp(): Promise<HTMLElement> {
  closeApp()
  resetVoiceService()
  const div = document.createElement('div')
  document.body.appendChild(div)
  const root = createRoot(div)
  mounts.push({ div, root })
  await act(async () => {
    root.render(<MobileApp client={createMobileClient(phone.transport)} />)
  })
  await until(() => byId('mobile-home-screen'))
  return div
}
function closeApp(): void {
  for (const { div, root } of mounts.splice(0)) {
    act(() => root.unmount())
    div.remove()
  }
}

async function newNote(): Promise<void> {
  await pressNewDocument(document, 'voicenote', press)
  await until(() => byId('voice-start'))
}
async function record(durationMs = 10_000): Promise<void> {
  await newNote()
  await press('voice-start')
  await until(() => byId('voice-finish'))
  await act(async () => phone.record(durationMs))
  await settle()
}
/** A recording that is finished and asked about. */
async function recorded(durationMs?: number): Promise<void> {
  await record(durationMs)
  await press('voice-finish')
  await until(() => byId('voice-settle'))
}
const fileOf = async (key = 'saved'): Promise<OpenedNote> =>
  openNote(bytesSource(phone.documents.get(key)!.bytes!))

beforeEach(() => {
  phone = new VoicePhone()
  localStorage.clear()
})
afterEach(() => {
  closeApp()
  resetVoiceService()
  document.body.innerHTML = ''
})

describe('recording', () => {
  it('goes from [+] to a saved note that is written down', async () => {
    await openApp()
    await newNote()
    expect(text()).toContain('녹음한 소리는 이 휴대폰을 떠나지 않습니다.')
    expect(byId('voice-microphone')?.textContent).toContain('휴대폰 마이크')
    await until(() => text().includes('소리가 들어오고 있습니다'))
    expect(command('mobile_voice_meter')[0]!.args).toEqual({ on: true, microphone: null })

    await press('voice-start')
    await until(() => byId('voice-finish'))
    // The microphone is the recorder's now.
    expect(command('mobile_voice_meter').at(-1)!.args.on).toBe(false)
    await act(async () => phone.record(3_000))
    await press('voice-mark')
    await type('voice-memo', '예산은 다음 주에')
    await act(async () => phone.record(10_000))
    await until(() => text().includes('00:10') || text().includes('0:10'))
    const session = phone.session!
    await until(
      () => (phone.json<{ items: unknown[] }>(`${session}/notes.json`)?.items.length ?? 0) === 2,
    )
    // Entered by nobody, and kept all the same.
    await type('voice-memo', '끝에 적은 것', false)

    await press('voice-finish')
    await until(() => byId('voice-settle'))
    expect(text()).toContain('녹음을 저장할까요?')
    // Nothing is written down, and nothing can be lost, before the person has answered.
    expect(phone.hearing).toBeNull()
    await press('voice-settle-save')
    await until(() => phone.documents.get('saved')?.bytes)
    await until(() => !byId('voice-settle'))
    const { note } = await fileOf()
    expect(note.manifest.durationMs).toBe(10_000)
    expect(note.notes.items.map(({ kind, text, atMs }) => [kind, text, atMs])).toEqual([
      ['mark', '', 3_000],
      ['memo', '예산은 다음 주에', 3_000],
      ['memo', '끝에 적은 것', 10_000],
    ])
    // The sound was read back in the file before the one beside it went.
    const order = phone.calls.map(({ command }) => command)
    const gone = phone.calls.findIndex(
      ({ command, args }) => command === 'mobile_voice_folder_remove' && args.what !== 'draft',
    )
    expect(order.indexOf('mobile_voice_note_write')).toBeLessThan(gone)
    expect(order.lastIndexOf('mobile_voice_checksum', gone)).toBeGreaterThan(0)

    await until(() => phone.hearing)
    await act(async () => phone.hear(SAID))
    await until(() => text().includes('시작합시다.'))
    expect(text()).toContain('화자 1')
    expect(text()).toContain('좋습니다.')
  })

  it('never ends by going back, and the home shows it', async () => {
    await openApp()
    await record(5_000)
    const back = (window as unknown as Record<string, () => boolean>)[SYSTEM_BACK]!
    await act(async () => void back())
    await until(() => byId('mobile-home-screen'))
    expect(phone.session).not.toBeNull()
    expect(command('mobile_voice_send')).toEqual([])
    await until(() => byId('voice-home-recording'))
    expect(byId('voice-home-recording')!.textContent).toContain('녹음 중')
    await act(async () => phone.record(8_000))
    await until(() => byId('voice-home-recording')!.textContent!.includes('0:08'))
    expect(byId('voice-home-recording')!.textContent).not.toContain('녹음되지 않습니다')
    // Worst of all would be to take it for recording when it is not.
    for (const state of ['waiting-microphone', 'paused'] as const) {
      await act(async () => phone.record(8_000, { state }))
      await until(() => text().includes('지금은 녹음되지 않습니다.'))
      expect(byId('voice-home-recording')!.textContent).not.toContain('녹음 중')
    }
    await act(async () => phone.record(8_200, { state: 'recording' }))
    // What is being recorded is not among the unsaved ones.
    expect(byId('voice-home-unsaved')).toBeNull()

    await press('보기')
    await until(() => byId('voice-finish'))
    const wave = () => document.querySelector('.voice-wave')!
    await until(() => wave().hasAttribute('data-live'))
    expect(text()).toContain('화면을 꺼도 녹음은 계속되고')
    await press('voice-pause')
    await until(() => text().includes('지금은 녹음되지 않습니다.'))
    expect(text()).not.toContain('녹음은 계속되')
    expect(wave().hasAttribute('data-live')).toBe(false)
    const heights = [...wave().querySelectorAll('i')].map((bar) => bar.style.height)
    expect(new Set(heights)).toEqual(new Set(['4%']))
    await press('voice-finish')
    await until(() => byId('voice-settle'))
  })

  it('tells why it did not begin', async () => {
    phone.refuse.set('mobile_voice_begin', 'not-allowed')
    await openApp()
    await newNote()
    await press('voice-start')
    await until(() => text().includes('마이크를 쓸 수 없어 녹음을 시작하지 않았습니다.'))
    expect(byId('voice-start')!.hasAttribute('disabled')).toBe(false)
    // and leaves no empty folder behind
    expect(phone.folders).toEqual([])
  })

  it('does not open the microphone before the person was asked', async () => {
    phone.permission = 'prompt'
    await openApp()
    await newNote()
    await until(() => text().includes('녹음을 시작하면 마이크를 쓸지 묻습니다'))
    expect(command('mobile_voice_meter')).toEqual([])
  })

  it('says that no sound came in', async () => {
    await openApp()
    await newNote()
    await press('voice-start')
    await until(() => byId('voice-finish'))
    await press('voice-finish')
    await until(() => text().includes('소리가 들어오지 않아 남긴 녹음이 없습니다.'))
    expect(phone.folders).toEqual([])
  })

  it('asks about what came after a long break, and once more before it goes', async () => {
    await openApp()
    await record(5_000)
    await act(async () =>
      phone.record(65_000, {
        confirmFromMs: 5_000,
        notices: [
          { type: 'ask-after-break', confirmFromMs: 5_000, reason: 'call', lengthMs: 720_000 },
        ],
      }),
    )
    await until(() => byId('voice-ask'))
    expect(byId('voice-ask')!.textContent).toContain('12분 동안 끊겼다가 이어졌습니다.')
    await press('이어진 부분 버리고 마치기')
    expect(command('mobile_voice_send')).toEqual([])
    await press('voice-discard-since-ok')
    expect(command('mobile_voice_send')[0]!.args.request).toEqual({
      type: 'discard-and-finish',
      confirmFromMs: 5_000,
    })
    await until(() => byId('voice-settle'))
  })
})

describe('what becomes of a recording', () => {
  it('stays with [Later], also when the app is begun anew', async () => {
    await openApp()
    await recorded()
    await press('voice-settle-later')
    await until(() => phone.hearing)
    await press('editor-back-btn')
    await until(() => byId('voice-home-unsaved'))
    // Nothing was asked: there is nothing to lose.
    expect(byId('unsaved-switch-modal')).toBeNull()
    expect(byId('voice-home-unsaved')!.textContent).toContain('10초')
    const [session] = phone.folders

    await openApp()
    await until(() => byId('voice-home-unsaved'))
    await press('열기')
    await until(() => byId('editor-header'))
    expect(phone.folders).toEqual([session])
    expect(byId('voice-settle')).toBeNull()
  })

  it('goes with [Discard] only after a second question', async () => {
    await openApp()
    await recorded()
    await press('voice-settle-discard')
    await press('voice-discard-cancel')
    expect(phone.folders).toHaveLength(1)
    await press('voice-settle-discard')
    await press('voice-discard-ok')
    await until(() => byId('voice-start'))
    expect(phone.folders).toEqual([])
  })

  it('is still there when it cannot be saved', async () => {
    await openApp()
    await recorded()
    phone.refuse.set('mobile_voice_note_write', 'diskFull')
    await press('voice-settle-save')
    await until(() => text().includes('자리가 모자라 노트를 저장하지 못했습니다.'))
    expect(phone.folders).toHaveLength(1)
    expect(byId('voice-settle')).not.toBeNull()
    phone.refuse.clear()
    await press('voice-settle-save')
    await until(() => phone.documents.get('saved')?.bytes)
  })

  it('is asked about again when the person backs out of picking a place', async () => {
    await openApp()
    await recorded()
    phone.place = null
    await press('voice-settle-save')
    await settle()
    expect(byId('voice-settle')).not.toBeNull()
    expect(phone.folders).toHaveLength(1)
  })

  it('is deleted from the home after a question', async () => {
    await openApp()
    await recorded()
    await press('voice-settle-later')
    await press('editor-back-btn')
    await until(() => byId('voice-home-unsaved'))
    await press('지우기')
    expect(phone.folders).toHaveLength(1)
    await press('voice-home-delete-ok')
    await until(() => byId('voice-home-unsaved') === null)
    expect(phone.folders).toEqual([])
  })

  it('can go on, or end, when it broke off', async () => {
    await openApp()
    await record(4_000)
    const { session } = phone
    await act(async () => phone.breakOff())
    await until(() => byId('voice-broke-off'))
    await press('이어서 녹음')
    await until(() => phone.session)
    await until(() => byId('voice-broke-off') === null)
    await act(async () => phone.breakOff())

    await openApp()
    await until(() => text().includes('녹음이 끊겼습니다'))
    // Looking at the list does not end it.
    expect(command('mobile_voice_recover')).toEqual([])
    await press('이어서 녹음')
    await until(() => byId('voice-finish'))
    expect(phone.session).toBe(session)
    await act(async () => phone.breakOff())

    await openApp()
    await until(() => text().includes('녹음이 끊겼습니다'))
    await press('녹음 마치기')
    await until(() => byId('editor-header'))
    expect(phone.folders).toEqual([session])
  })
})

describe('writing down', () => {
  it('asks before it fetches the models, and begins by itself after that', async () => {
    phone.models = { ready: false, bytes: 495_000_000, have: 0 }
    await openApp()
    await recorded()
    await press('voice-settle-later')
    await until(() => byId('voice-models'))
    expect(byId('voice-models')!.textContent).toContain('495MB')
    expect(phone.asked.every(({ fetch }) => fetch === null)).toBe(true)
    await press('voice-models-get')
    await until(() => phone.fetch)
    expect(phone.asked.at(-1)!.fetch).toEqual({ wifiOnly: true })
    // The size is not known for a moment.
    await until(() => byId('voice-hearing')?.textContent?.includes('받아쓰기 모델 받는 중'))
    expect(byId('voice-hearing')!.textContent).toContain('0%')
    expect(text()).not.toContain('NaN')
    phone.fetch = { bytes: 495_000_000, have: 99_000_000, waiting: null }
    await until(() => byId('voice-hearing')!.textContent!.includes('20%'))
    phone.fetch = { bytes: 495_000_000, have: 99_000_000, waiting: 'wifi' }
    await until(() => byId('voice-hearing')!.textContent!.includes('Wi‑Fi에 연결되면'))

    phone.fetch = null
    phone.models = { ready: true, bytes: 495_000_000, have: 495_000_000 }
    await act(async () => phone.hear(SAID.slice(0, 1), null))
    await until(() => byId('voice-hearing')!.textContent!.includes('글로 옮기는 중'))
    // Who speaks is known before the words are.
    expect(document.querySelectorAll('[data-coming]').length).toBe(2)
    await act(async () => phone.hear(SAID.slice(1)))
    await until(() => text().includes('좋습니다.'))
    await until(() => byId('voice-hearing') === null)
  }, 15_000)

  it('stops at once for the person, and goes on when asked', async () => {
    await openApp()
    await recorded()
    await press('voice-settle-later')
    await until(() => byId('voice-hearing-stop'))
    await press('voice-hearing-stop')
    await until(() => byId('voice-hearing')!.textContent!.includes('된 데까지 남아 있습니다'))
    expect(phone.hearing).toBeNull()
    await press('이어서 옮기기')
    await until(() => phone.hearing)
  })

  it('does not begin anew by itself after the engine died', async () => {
    await openApp()
    await recorded()
    await press('voice-settle-later')
    await until(() => phone.hearing)
    await act(async () => phone.endHearing('died'))
    await until(() => text().includes('글로 옮기다가 앱이 꺼졌습니다.'))
    expect(phone.hearing).toBeNull()
    expect(named('이어서 옮기기')).toBeTruthy()
  })

  it('offers to send the note to a computer where it cannot be written down', async () => {
    phone.hears = false
    await openApp()
    await recorded()
    await press('voice-settle-later')
    await until(() => byId('voice-send-pc'))
    expect(text()).toContain('이 휴대폰에서는 글로 옮길 수 없습니다.')
    await press('voice-send-pc')
    await until(() => phone.shared.length === 1)
    const { note, sounds } = await openNote(bytesSource(phone.shared[0]!.bytes))
    expect(note.manifest.durationMs).toBe(10_000)
    expect(sounds.size).toBe(1)
    expect(phone.shared[0]!.name).toMatch(/^녹음 .*\.voicenote$/)
  })

  it('goes on behind the app, and the words are there when the note is opened again', async () => {
    await openApp()
    await recorded()
    await press('voice-settle-save')
    await until(() => phone.hearing)
    await press('editor-back-btn')
    await until(() => byId('mobile-home-screen'))
    expect(phone.hearing).not.toBeNull()
    // The folder is still the engine's: it may have written there in this very moment.
    await act(async () => phone.hear(SAID))
    // The file gets the text without being opened, so that it has it wherever it goes.
    await until(() => command('mobile_voice_note_write').length === 2)
    const { note } = await fileOf()
    expect(note.transcript.state).toBe('done')
    expect(note.transcript.turns).toHaveLength(2)
    await press(document.querySelector('[data-testid="home-recent-list"] button'))
    await until(() => text().includes('좋습니다.'))
  })
})

describe('the settings', () => {
  it('delete the models after a question', async () => {
    await openApp()
    await press(named('설정'))
    await press('settings-open-storage')
    await until(() => byId('voice-settings-models'))
    expect(byId('voice-settings-models')!.textContent).toContain('495MB')
    await press(byId('voice-settings-models')!.querySelector('button'))
    expect(command('mobile_voice_models_remove')).toEqual([])
    const asked = document.querySelector('[role="alertdialog"]')!
    expect(asked.textContent).toContain('녹음과 글은 그대로 있습니다.')
    await press([...asked.querySelectorAll('button')].at(-1))
    await until(() => byId('voice-settings-models')!.textContent!.includes('받지 않음'))
  })
})

describe('a note file', () => {
  it('says why it cannot be opened', async () => {
    const bytes = new Uint8Array(Buffer.from('not a note'))
    phone.documents.set('bad', { name: '회의.voicenote', bytes })
    await openApp()
    await press(document.querySelector('[data-testid="home-recent-list"] button'))
    await until(() => text().includes('녹음 노트 파일이 아니거나 망가졌습니다.'))
  })
})
