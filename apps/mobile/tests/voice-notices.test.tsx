import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RecorderNotice } from '@genoffice/mobile-bridge/voice'
import { SYSTEM_BACK } from '../src/renderer/shell/backStack'
import {
  beginAnew,
  byId,
  command,
  openApp,
  phone,
  press,
  putAway,
  record,
  recorded,
  settle,
  text,
  until,
} from './helpers/voiceApp'

// What the recorder has to tell reaches the person on every screen of the app, once.
vi.mock('../src/renderer/editors/voice/released', () => ({ hasVoiceNotes: true }))

beforeEach(beginAnew)
afterEach(() => {
  vi.restoreAllMocks()
  putAway()
})

const NO_SOUND = '마이크에서 소리가 들어오지 않습니다.'
const DISK_LOW = '저장 공간이 거의 찼습니다.'
const toast = () => byId('mobile-toast')?.textContent ?? ''
const tell = (notice: RecorderNotice) => act(async () => phone.notify(notice))
const seen = () =>
  command('mobile_voice_send')
    .map(({ args }) => args.request as { type: string; notices?: string[] })
    .filter(({ type }) => type === 'notices-seen')
    .map(({ notices }) => notices)
const systemBack = () =>
  act(async () => void (window as unknown as Record<string, () => boolean>)[SYSTEM_BACK]!())
const turn = async (visibility: 'visible' | 'hidden') => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(visibility)
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
}

/** It records, and the person is on another screen. */
async function recordAndLeave(): Promise<void> {
  await openApp()
  await record(5_000)
  await systemBack()
  await until(() => byId('voice-home-recording'))
}

describe('a notice of the recorder', () => {
  it('comes over an open document, one after the other, and is not said again', async () => {
    // A saved note is the document; its screen shows nothing of another recording.
    await openApp()
    await recorded()
    await press('voice-settle-save')
    await until(() => phone.documents.get('saved')?.bytes)
    await press('editor-back-btn')
    await until(() => byId('mobile-home-screen'))
    await record(5_000)
    await systemBack()
    await press(document.querySelector('[data-testid="home-recent-list"] button')!)
    await until(() => byId('editor-header'))
    expect(byId('voice-finish')).toBeNull()

    await tell({ type: 'no-sound' })
    await until(() => toast().includes(NO_SOUND))
    await tell({ type: 'disk-low' })
    // The first one keeps its time.
    await settle(300)
    expect(toast()).toContain(NO_SOUND)
    await until(() => toast().includes(DISK_LOW))
    await until(() => toast() === '')
    await act(async () => phone.record(9_000))
    await settle(300)
    expect(toast()).toBe('')
    // Whoever leaves the app now has not seen them on the recording screen.
    expect(seen()).toEqual([])
  })

  it('stands on the home as long as it is true', async () => {
    await recordAndLeave()
    await tell({ type: 'no-sound' })
    const line = () => byId('voice-home-recording')!.textContent!
    await until(() => line().includes(NO_SOUND))
    expect(line()).toContain('녹음 중')
    await act(async () => phone.record(6_000, { notices: [] }))
    await until(() => !line().includes(NO_SOUND))
  })

  it('is no toast on the recording screen, which tells the recorder that it was seen', async () => {
    await openApp()
    await record(5_000)
    await tell({ type: 'no-sound' })
    await until(() => text().includes(NO_SOUND))
    await act(async () => phone.record(6_000))
    await settle(300)
    expect(toast()).toBe('')
    expect(seen()).toEqual([['no-sound']])
    await tell({ type: 'disk-low' })
    await until(() => seen().length === 2)
    expect(seen()[1]).toEqual(['no-sound', 'disk-low'])
    // Nor does it come after the person has gone on to another screen.
    await systemBack()
    await until(() => byId('voice-home-recording'))
    await settle(300)
    expect(toast()).toBe('')
  })

  it('says on every screen that another microphone records', async () => {
    await openApp()
    await record(5_000)
    await tell({ type: 'switched', device: { id: 'headset', name: '이어폰' } })
    await until(() => toast().includes('다른 마이크로 녹음합니다: 이어폰'))
  })

  it('waits while nobody sees the app, and then comes only if it still holds', async () => {
    await recordAndLeave()
    await turn('hidden')
    await tell({ type: 'no-sound' })
    await tell({ type: 'disk-low' })
    await settle(300)
    expect(toast()).toBe('')
    await act(async () => phone.record(6_000, { notices: [{ type: 'disk-low' }] }))
    await settle()
    await turn('visible')
    await until(() => toast().includes(DISK_LOW))
    expect(seen()).toEqual([])
  })

  it('does not count as seen while the app is not in front', async () => {
    await openApp()
    await record(5_000)
    await turn('hidden')
    await tell({ type: 'no-sound' })
    await settle(300)
    expect(seen()).toEqual([])
    await turn('visible')
    await until(() => seen().length === 1)
  })
})
