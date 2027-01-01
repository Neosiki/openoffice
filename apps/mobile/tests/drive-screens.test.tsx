import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DriveEntry, DriveState } from '@genoffice/mobile-bridge/drive'
import { MobileCommandError, type MobileClient } from '@genoffice/mobile-bridge/transport'
import { DriveLayer } from '../src/renderer/home/drive/DriveLayer'
import { resetDriveForTest, useDriveState } from '../src/renderer/home/drive/driveStore'
import { FoldersTab } from '../src/renderer/home/FoldersTab'
import type { HomeHost } from '../src/renderer/home/homeHost'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { driveStrings } from '../src/renderer/i18n/drive'
import { DriveSection } from '../src/renderer/settings/sections/DriveSection'
import { availablePage } from '../src/renderer/settings/settingsPages'
import { BackStackProvider } from '../src/renderer/shell/backStack'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ko = driveStrings.ko

const OFF: DriveState = {
  connected: false,
  expired: false,
  name: '',
  email: '',
  trainingAck: false,
  aiAccess: true,
  waiting: 0,
  copiesBytes: 0,
  questions: [],
}
const ON: DriveState = {
  ...OFF,
  connected: true,
  name: '홍길동',
  email: 'someone@example.com',
  trainingAck: true,
}

const entry = (id: string, more: Partial<DriveEntry> = {}): DriveEntry => ({
  id,
  name: `${id}.docx`,
  format: 'docx',
  google: false,
  modifiedAt: '2026-12-01T01:02:03Z',
  canEdit: true,
  waiting: false,
  keptHere: false,
  ...more,
})

type Args = Record<string, unknown> | undefined

/** A native side with Drive: `state` is what it holds, `answers` what the other commands say. */
function backend(first: DriveState | null, answers: Record<string, (args: Args) => unknown> = {}) {
  let state = first
  let changed = () => {}
  const invoke = vi.fn(async (command: string, args?: Args) => {
    const name = command.replace(/^mobile_drive_/, '')
    if (answers[name]) return answers[name](args)
    if (name === 'state') return state
    if (name === 'take_notices') return []
    if (name === 'list') return { files: [] }
    if (name === 'set_training_ack') return (state = { ...state!, trainingAck: args!.on === true })
    if (name === 'connect') return (state = { ...ON })
    if (name === 'disconnect') return (state = { ...OFF, trainingAck: true })
    if (name === 'answer') return (state = { ...state!, questions: [] })
    return { ok: true }
  })
  const listen = vi.fn(async (event: string, told: () => void) => {
    if (event === 'mobile:drive-changed') changed = told
    return () => {}
  })
  const host = {
    client: { transport: { invoke, listen } } as unknown as MobileClient,
    openSession: vi.fn(async () => {}),
    createNew: vi.fn(async () => {}),
    showToast: vi.fn(),
    refreshHome: vi.fn(async () => {}),
    openSettings: vi.fn(),
  }
  return {
    host: host as typeof host & HomeHost,
    set: async (next: DriveState) => {
      state = next
      await act(async () => changed())
      await flush()
    },
    calls: (name: string) =>
      invoke.mock.calls.filter(([command]) => command === `mobile_drive_${name}`).map((c) => c[1]),
  }
}

const roots: Root[] = []

async function render(node: ReactNode): Promise<void> {
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  roots.push(root)
  act(() => {
    root.render(
      <MobileLocaleProvider lang="ko">
        <BackStackProvider>{node}</BackStackProvider>
      </MobileLocaleProvider>,
    )
  })
  await flush()
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 12; i++) await Promise.resolve()
  })
}

const at = (id: string) => document.body.querySelector<HTMLElement>(`[data-testid="${id}"]`)

async function press(id: string): Promise<void> {
  const el = at(id)
  if (!el) throw new Error(`${id} is missing`)
  act(() => el.click())
  await flush()
}

const refusal = (key: string) =>
  new MobileCommandError({ code: 'NETWORK_ERROR', messageKey: `mobile.drive.${key}` } as never)

beforeEach(() => {
  resetDriveForTest()
  vi.spyOn(window.history, 'back').mockImplementation(() => {
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
})

afterEach(() => {
  act(() => {
    while (roots.length > 0) roots.pop()?.unmount()
  })
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

describe('Google Drive in the folders tab', () => {
  it('is not there in a build without it', async () => {
    await render(<FoldersTab host={backend(null).host} />)
    expect(at('home-folders')).not.toBeNull()
    expect(at('home-drive-entry')).toBeNull()
  })

  it('leads to its settings until it is connected', async () => {
    const { host } = backend(OFF)
    await render(<FoldersTab host={host} />)
    expect(at('home-drive-open')?.textContent).toContain(ko.driveOffHint)
    await press('home-drive-open')
    expect(host.openSettings).toHaveBeenCalledWith('drive')
    expect(at('home-drive')).toBeNull()
  })

  it('lists the chosen files with what a save will do, and opens one', async () => {
    const session = { sessionId: 's1' }
    const { host, calls } = backend(ON, {
      list: () => ({
        files: [
          entry('plain'),
          entry('google', { google: true, name: '계획' }),
          entry('locked', { canEdit: false }),
          entry('waits', { waiting: true, google: true }),
          entry('here', { keptHere: true }),
          entry('film', { format: null, name: 'film.mp4' }),
        ],
      }),
      open: () => session,
    })
    await render(<FoldersTab host={host} />)
    expect(at('home-drive-open')?.textContent).toContain(ON.email)
    await press('home-drive-open')
    const says = (id: string) => at(`home-drive-file-${id}`)?.textContent
    expect(says('google')).toContain(ko.driveSaveOffice)
    expect(says('locked')).toContain(ko.driveReadOnly)
    expect(says('waits')).toContain(ko.driveWaiting)
    expect(says('here')).toContain(ko.driveKeptHere)
    expect(says('film')).toContain(ko.driveUnsupported)
    expect((at('home-drive-file-film') as HTMLButtonElement).disabled).toBe(true)

    await press('home-drive-file-plain')
    expect(calls('open')).toEqual([{ id: 'plain' }])
    expect(host.openSession).toHaveBeenCalledWith(session)
  })

  it('opens the one file that was chosen, and only lists several', async () => {
    let chosen = ['one']
    const { host, calls } = backend(ON, { pick: () => chosen, open: () => ({ sessionId: 's' }) })
    await render(<FoldersTab host={host} />)
    await press('home-drive-open')
    await press('home-drive-pick')
    expect(calls('open')).toEqual([{ id: 'one' }])
    chosen = ['two', 'three']
    await press('home-drive-pick')
    expect(calls('open')).toHaveLength(1)
    expect(host.showToast).toHaveBeenLastCalledWith(ko.driveAdded.replace('{count}', '2'))
  })

  it('says nothing when Google’s window was closed, and says why a file did not open', async () => {
    const { host } = backend(ON, {
      list: () => ({ files: [entry('big')] }),
      pick: () => Promise.reject(refusal('cancelled')),
      open: () => Promise.reject(refusal('tooLarge')),
    })
    await render(<FoldersTab host={host} />)
    await press('home-drive-open')
    await press('home-drive-pick')
    expect(host.showToast).not.toHaveBeenCalled()
    await press('home-drive-file-big')
    expect(host.showToast).toHaveBeenCalledWith({ message: ko.driveErrTooLarge, tone: 'error' })
  })

  it('reads the list again when a save arrived, and leaves it when the connection ends', async () => {
    const { host, calls, set } = backend(ON)
    await render(<FoldersTab host={host} />)
    await press('home-drive-open')
    expect(calls('list')).toHaveLength(1)
    await set({ ...ON, waiting: 0 })
    expect(calls('list')).toHaveLength(2)
    await set({ ...OFF, expired: true, trainingAck: true })
    expect(at('home-drive')).toBeNull()
    expect(at('home-drive-open')?.textContent).toContain(ko.driveErrNotConnected)
  })
})

describe('what Drive asks and tells', () => {
  const CHANGED = { id: 7, kind: 'changed', name: '보고서.docx' } as const

  it('asks about a file that changed; the filled button is the one that loses nothing', async () => {
    const { host, calls, set } = backend(ON)
    await render(<DriveLayer host={host} />)
    expect(at('drive-question')).toBeNull()
    await set({ ...ON, questions: [CHANGED] })
    expect(at('drive-question')?.textContent).toContain('보고서.docx')
    expect(at('drive-answer-copy')?.className).toContain('mobile-btn-primary')
    expect(at('drive-answer-overwrite')?.className).not.toContain('mobile-btn-primary')
    await press('drive-answer-copy')
    expect(calls('answer')).toEqual([{ id: 7, choice: 'copy', copySuffix: ko.driveCopySuffix }])
    expect(at('drive-question')).toBeNull()
  })

  it('closing the question leaves it for the next save', async () => {
    const { host, calls } = backend({ ...ON, questions: [CHANGED] })
    await render(<DriveLayer host={host} />)
    act(() => at('drive-question')!.click())
    await flush()
    expect(calls('answer')).toEqual([expect.objectContaining({ id: 7, choice: 'later' })])
  })

  it('offers no overwriting of a file that cannot be written', async () => {
    const { host } = backend({ ...ON, questions: [{ ...CHANGED, kind: 'read-only' }] })
    await render(<DriveLayer host={host} />)
    expect(at('drive-answer-overwrite')).toBeNull()
    expect(at('drive-answer-keep')).not.toBeNull()
  })

  it('tells where a Google document’s changes went', async () => {
    let told = false
    const { host } = backend(ON, {
      take_notices: () => {
        if (told) return []
        told = true
        return [{ kind: 'saved-office-copy', name: '계획', copyName: '계획.docx' }]
      },
    })
    await render(<DriveLayer host={host} />)
    expect(host.showToast).toHaveBeenCalledTimes(1)
    expect(host.showToast.mock.calls[0]![0].message).toContain('계획.docx')
  })
})

describe('the settings page', () => {
  function Page({ host }: { readonly host: HomeHost }) {
    const drive = useDriveState(host.client)
    return drive && <DriveSection host={host} drive={drive} aiEnabled openSessionId="open" />
  }

  it('is not there in a build without Drive, and nothing is asked or told', async () => {
    const { host, calls } = backend(null)
    await render(
      <>
        <Page host={host} />
        <DriveLayer host={host} />
      </>,
    )
    expect(document.body.textContent).toBe('')
    expect(calls('take_notices')).toEqual([])
    expect(host.showToast).not.toHaveBeenCalled()
    const page = { aiEnabled: true, freeSolarOn: false, hasClient: true }
    expect(availablePage('drive', { ...page, hasDrive: false })).toBe('root')
    expect(availablePage('drive', { ...page, hasDrive: true })).toBe('drive')
  })

  it('connects only after the training item was confirmed', async () => {
    const { host, calls } = backend(OFF)
    await render(<Page host={host} />)
    expect((at('settings-drive-connect') as HTMLButtonElement).disabled).toBe(true)
    await press('settings-drive-training')
    expect(calls('set_training_ack')).toEqual([{ on: true }])
    await press('settings-drive-connect')
    expect(at('settings-drive-connect')).toBeNull()
    expect(document.body.textContent).toContain(ON.email)
    expect(at('settings-drive-ai')).not.toBeNull()
  })

  it('says why connecting failed, and keeps quiet when the person closed it', async () => {
    let why = 'scope'
    const { host } = backend(
      { ...OFF, trainingAck: true },
      { connect: () => Promise.reject(refusal(why)) },
    )
    await render(<Page host={host} />)
    await press('settings-drive-connect')
    expect(at('settings-drive-alert')?.textContent).toBe(ko.driveFailScope)
    why = 'cancelled'
    await press('settings-drive-connect')
    expect(at('settings-drive-alert')).toBeNull()
  })

  it('keeps the open document’s copy when the copies are cleared', async () => {
    const { host, calls } = backend({ ...ON, copiesBytes: 5_000_000 })
    await render(<Page host={host} />)
    await press('settings-drive-clear')
    expect(calls('clear_copies')).toEqual([{ openSessionId: 'open' }])
  })
})
