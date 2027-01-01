// Leaving an HWP document right after typing, in the whole app: nothing typed last is dropped, and
// [Done] saves once.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMobileClient, type MobileTransport } from '@genoffice/mobile-bridge/transport'

const studio = vi.hoisted(() => ({
  text: '',
  dirty: false,
  /** Holds back the answer whether the document was changed. */
  hold: null as Promise<void> | null,
}))
vi.mock('@rhwp/editor', () => ({
  createStudio: vi.fn(async (container: HTMLElement) => {
    const frame = document.createElement('iframe')
    container.appendChild(frame)
    const bytes = async () => new TextEncoder().encode(studio.text)
    return {
      element: frame,
      chrome: { set: async () => {} },
      commands: {
        execute: async () => {},
        context: async () => {
          await studio.hold
          return { passwordProtected: false, isDirty: studio.dirty }
        },
      },
      plugins: { load: async () => {}, invoke: async () => null },
      loadFile: async (data: Uint8Array) => {
        studio.text = new TextDecoder().decode(data)
        studio.dirty = false
      },
      exportHwp: bytes,
      exportHwpx: bytes,
      exportHwpVerify: async () => ({ pageCountBefore: 1, pageCountAfter: 1, recovered: true }),
      notifySaved: async () => {
        const wasDirty = studio.dirty
        studio.dirty = false
        return { ok: true, wasDirty }
      },
      destroy: () => frame.remove(),
    }
  }),
}))
vi.mock('../src/renderer/assets/fonts', () => ({ registerMobileKoreanFonts: async () => {} }))
vi.mock('../src/renderer/editors/rhwpEngine', () => ({
  openFlowDocument: async () => ({ free: () => {} }),
  releaseRhwpEngine: () => {},
}))

import { MobileApp } from '../src/renderer/App'
import { getHomeRuntime } from '../src/renderer/home/homeRuntime'
import { resetIncomingForTest } from '../src/renderer/home/incoming'
import { translateMobile } from '../src/renderer/i18n'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let div: HTMLElement
const settle = () =>
  act(async () => {
    if (vi.isFakeTimers()) {
      await vi.advanceTimersByTimeAsync(25)
      return
    }
    for (let i = 0; i < 25; i++) await new Promise((r) => setTimeout(r, 0))
  })
const byId = (id: string) => div.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const press = async (id: string) => {
  expect(byId(id), id).not.toBeNull()
  await act(async () => byId(id)!.click())
  await settle()
}
const systemBack = async () => {
  act(() => void window.dispatchEvent(new PopStateEvent('popstate')))
  await settle()
}
const asking = () => byId('unsaved-switch-modal')
const mode = () => div.querySelector('.mobile-shell')!.getAttribute('data-mode')

/** Where the document comes from: a file, [New], or another app. */
type Origin = 'file' | 'new' | 'received'

async function start(origin: Origin = 'file') {
  const device = {
    files: { session: 'DISK', other: 'OTHER' } as Record<string, string>,
    /** The recovery copies, by document. */
    copies: {} as Record<string, string>,
    /** How the system save dialog ends, if not with a file. */
    saveAsFails: null as { code: string; messageKey: string } | null,
    /** What was written with the system save dialog. */
    savedAs: [] as string[],
    saves: [] as string[],
    /** Holds back writing a file. */
    hold: null as Promise<void> | null,
    /** Holds back the next write. */
    holdWriting: () => {
      let go = () => {}
      device.hold = new Promise((resolve) => {
        go = resolve
      })
      return async () => {
        device.hold = null
        await act(async () => go())
        await settle()
      }
    },
    incoming: null as unknown,
  }
  const session = (id: string) => ({
    sessionId: id,
    docKey: `key-${id}`,
    name: `${id}.hwpx`,
    ext: 'hwpx',
    format: 'hwpx',
    writable: true,
    ephemeral: false,
    uriHint: `content://${id}`,
  })
  const transport: MobileTransport = {
    async invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
      const answer = (value: unknown) => value as T
      const id = String(args.sessionId)
      switch (command) {
        case 'mobile_get_app_prefs':
        case 'mobile_set_app_prefs':
          return answer({ lang: 'en', theme: 'system', hwpDefaultFormat: 'hwpx', aiEnabled: false })
        case 'mobile_get_ai_settings':
          return answer({ selectedProvider: 'auto', modelByProvider: {}, configuredProviders: {} })
        case 'mobile_chatgpt_status':
          return answer({ state: 'hidden' })
        case 'mobile_list_recent_docs':
          return answer([
            { id: 'r', docKey: 'key-session', name: 'session.hwpx', format: 'hwpx', openedAt: 1 },
            { id: 'r2', docKey: 'key-other', name: 'other.hwpx', format: 'hwpx', openedAt: 2 },
          ])
        case 'mobile_recovery_list':
        case 'mobile_hwp_backup_list':
        case 'mobile_hwp_new_tabs':
          return answer([])
        case 'mobile_home_take_incoming':
          return answer(null)
        case 'mobile_consume_pending_open_intent': {
          const incoming = device.incoming
          device.incoming = null
          return answer(incoming)
        }
        case 'mobile_open_recent_doc':
          return answer(session(args.id === 'r2' ? 'other' : 'session'))
        case 'mobile_read_file_bytes':
          return answer({ bytesBase64: btoa(device.files[id]) })
        case 'mobile_create_untitled_session':
          return answer({ ...session('new'), writable: false, uriHint: undefined })
        case 'mobile_recovery_write':
          device.copies[String(args.docKey)] = atob(args.bytesBase64 as string)
          return answer({ ok: true })
        case 'mobile_recovery_discard':
          delete device.copies[String(args.docKey)]
          return answer({ ok: true })
        case 'mobile_save_as_file_bytes':
          await device.hold
          // as the native side rejects: a plain object
          if (device.saveAsFails) throw device.saveAsFails
          device.savedAs.push(atob(args.bytesBase64 as string))
          return answer(session('copy'))
        case 'mobile_save_file_bytes':
          if (id === 'other') {
            device.files[id] = atob(args.bytesBase64 as string)
            return answer({})
          }
          device.saves.push(atob(args.bytesBase64 as string))
          await device.hold
          device.files[id] = atob(args.bytesBase64 as string)
          return answer({})
        default:
          return answer({ ok: true })
      }
    },
    async listen() {
      return () => {}
    },
  }
  await act(async () => root.render(<MobileApp client={createMobileClient(transport)} />))
  await settle()
  if (origin === 'file') {
    await press('home-file-row-open-recent:r')
  } else if (origin === 'new') {
    await act(async () => void (await getHomeRuntime()!.createNew('hwpx')))
    await settle()
  } else {
    device.incoming = { ...session('session'), writable: false, ephemeral: true }
    act(() => void window.dispatchEvent(new Event('ieum:incoming-document')))
    await settle()
  }
  // a new document opens in edit mode
  if (origin !== 'new') await press('editor-mode-toggle')
  expect(mode()).toBe('edit')
  return {
    device,
    /** Another app sends a document. */
    receive: async () => {
      device.incoming = session('other')
      act(() => void window.dispatchEvent(new Event('ieum:incoming-document')))
      await settle()
    },
  }
}
const type = (text: string) => {
  studio.text = text
  studio.dirty = true
}
const holdAnswer = () => {
  let go = () => {}
  studio.hold = new Promise((resolve) => {
    go = resolve
  })
  return async () => {
    studio.hold = null
    go()
    await settle()
  }
}
const tooLate = () =>
  act(async () => {
    if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(1100)
    else await new Promise((r) => setTimeout(r, 1100))
  })

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  // the blank document a new one starts from
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('BLANK'))
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true })
  div = document.createElement('div')
  document.body.appendChild(div)
  root = createRoot(div)
})
afterEach(async () => {
  studio.hold = null
  await act(async () => root.unmount())
  div.remove()
  studio.dirty = false
  resetIncomingForTest()
  window.localStorage.clear()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('going back twice right after typing', () => {
  it.each(['system back', 'the button'])('asks before it leaves (%s)', async (how) => {
    await start()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    type('TYPED')
    const answer = holdAnswer()
    await systemBack()
    expect(mode()).toBe('view')
    if (how === 'the button') await press('editor-back-btn')
    else await systemBack()
    expect(byId('editor-header')).not.toBeNull()
    expect(asking()).toBeNull()
    await answer()
    expect(asking()).not.toBeNull()
    expect(byId('editor-header')).not.toBeNull()
  })

  it('asks also when the page editor does not tell', async () => {
    await start()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    type('TYPED')
    holdAnswer()
    await systemBack()
    await systemBack()
    expect(asking()).toBeNull()
    await tooLate()
    await settle()
    expect(asking()).not.toBeNull()
  })

  it('leaves when nothing was typed', async () => {
    await start()
    await systemBack()
    await systemBack()
    expect(asking()).toBeNull()
    expect(byId('editor-header')).toBeNull()
  })
})

describe('a document that arrives right after typing', () => {
  it.each(['edit mode', 'view mode, entered before the answer'])('asks first (%s)', async (how) => {
    const app = await start()
    type('TYPED')
    const answer = holdAnswer()
    if (how !== 'edit mode') await systemBack()
    await app.receive()
    expect(byId('editor-header')!.textContent).toContain('session.hwpx')
    await answer()
    expect(asking()).not.toBeNull()
    expect(byId('editor-header')!.textContent).toContain('session.hwpx')
  })

  it('asks also when the page editor does not tell', async () => {
    const app = await start()
    type('TYPED')
    holdAnswer()
    await app.receive()
    await tooLate()
    await settle()
    expect(asking()).not.toBeNull()
  })

  it('opens when nothing was typed', async () => {
    const app = await start()
    await app.receive()
    expect(asking()).toBeNull()
    expect(byId('editor-header')!.textContent).toContain('other.hwpx')
  })
})

/** One of the answers to what is to become of unsaved changes. */
const answerWith = async (which: 'save' | 'discard') => {
  const buttons = asking()!.querySelectorAll<HTMLElement>('button')
  await act(async () => buttons[which === 'save' ? 0 : 1].click())
  await settle()
}

describe('saving on the way out', () => {
  it.each(['back', 'another document'])(
    'does not leave what was typed while it was written (%s)',
    async (how) => {
      const app = await start()
      type('TYPED')
      if (how === 'back') await press('editor-back-btn')
      else await app.receive()
      const go = app.device.holdWriting()
      await answerWith('save')
      type('TYPED MORE')
      await go()
      expect(app.device.files.session).toBe('TYPED')
      expect(byId('editor-header')!.textContent).toContain('session.hwpx')
      expect(byId('editor-save-btn')!.getAttribute('data-state')).toBe('dirty')
      await press('editor-back-btn')
      await answerWith('save')
      expect(app.device.files.session).toBe('TYPED MORE')
      expect(byId('editor-header')).toBeNull()
    },
  )

  it('leaves when nothing was typed meanwhile', async () => {
    const { device } = await start()
    type('TYPED')
    await press('editor-back-btn')
    await answerWith('save')
    expect(device.files.session).toBe('TYPED')
    expect(byId('editor-header')).toBeNull()
  })
})

describe('a save that ends after another document was opened', () => {
  /** The page editor tells of a change by itself. */
  const tell = async () => {
    act(() => {
      div
        .querySelector<HTMLIFrameElement>('.mobile-hwp-frame-host iframe')!
        .contentWindow!.dispatchEvent(new CustomEvent('ieum:dirty-changed', { detail: true }))
    })
    await settle()
  }
  const editOther = async () => {
    await press('home-file-row-open-recent:r2')
    expect(byId('editor-header')!.textContent).toContain('other.hwpx')
    await press('editor-mode-toggle')
    type('EDITED OTHER')
    await tell()
    expect(byId('editor-save-btn')!.getAttribute('data-state')).toBe('dirty')
  }
  const expectOther = async (device: Awaited<ReturnType<typeof start>>['device']) => {
    expect(byId('editor-header')!.textContent).toContain('other.hwpx')
    expect(mode()).toBe('edit')
    expect(byId('editor-save-btn')!.getAttribute('data-state')).toBe('dirty')
    await press('editor-save-btn')
    expect(device.files.other).toBe('EDITED OTHER')
  }

  it.each(['Save', 'Done'])('leaves that one as it is (%s)', async (how) => {
    const { device } = await start()
    type('TYPED')
    await tell()
    const go = device.holdWriting()
    if (how === 'Done') await press('editor-mode-toggle')
    else await press('editor-save-btn')
    expect(byId('editor-save-btn')!.getAttribute('data-state')).toBe('saving')
    await press('editor-back-btn')
    await answerWith('discard')
    await editOther()
    await go()
    await expectOther(device)
  })
})

describe('Done while its save is written', () => {
  it('does not save again', async () => {
    const { device } = await start()
    type('TYPED')
    let go = () => {}
    device.hold = new Promise((resolve) => {
      go = resolve
    })
    await press('editor-mode-toggle')
    await press('editor-mode-toggle')
    await press('editor-mode-toggle')
    expect(device.saves).toEqual(['TYPED'])
    expect(mode()).toBe('edit')
    device.hold = null
    await act(async () => go())
    await settle()
    expect(mode()).toBe('view')
    expect(device.saves).toEqual(['TYPED'])
    // the next one is another
    await press('editor-mode-toggle')
    type('TYPED MORE')
    await press('editor-mode-toggle')
    expect(device.saves).toEqual(['TYPED', 'TYPED MORE'])
    expect(mode()).toBe('view')
  })
})

describe.each(['new', 'received'] as const)(
  'Done in a %s document, which is in no file',
  (origin) => {
    const docKey = origin === 'new' ? 'key-new' : 'key-session'
    const CANCELLED = { code: 'USER_CANCELLED', messageKey: 'mobile.fs.cancelled' }
    const NO_ROOM = { code: 'INTERNAL_ERROR', messageKey: 'mobile.fs.write' }
    const saveState = () => byId('editor-save-btn')?.getAttribute('data-state')
    const toast = () => byId('mobile-toast')
    /** The system save dialog covers the app, which writes its recovery copy then. */
    const cover = async () => {
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
      act(() => void document.dispatchEvent(new Event('visibilitychange')))
      await settle()
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    }
    /** Types, presses [Done], and lets the save dialog end that way. */
    const done = async (device: Awaited<ReturnType<typeof start>>['device'], text: string) => {
      type(text)
      const end = device.holdWriting()
      await press('editor-mode-toggle')
      expect(saveState()).toBe('saving')
      await cover()
      await end()
    }

    it('ends editing when the save dialog is closed, and keeps what is unsaved', async () => {
      const { device } = await start(origin)
      device.saveAsFails = CANCELLED
      await done(device, 'TYPED')
      expect(mode()).toBe('view')
      expect(saveState()).toBe('dirty')
      expect(toast()!.textContent).toBe(translateMobile('en', 'doneSaveCancelled'))
      expect(toast()!.getAttribute('role')).toBe('status')
      expect(device.savedAs).toEqual([])
      expect(device.copies).toEqual({ [docKey]: 'TYPED' })
      // and goes on writing it while the document is only read
      await cover()
      expect(device.copies).toEqual({ [docKey]: 'TYPED' })
    })

    it('goes on editing after that, and saves with the next Done', async () => {
      const { device } = await start(origin)
      device.saveAsFails = CANCELLED
      await done(device, 'TYPED')
      await press('editor-mode-toggle')
      expect(mode()).toBe('edit')
      // closed once more, with nothing typed since
      await press('editor-mode-toggle')
      expect(mode()).toBe('view')
      expect(saveState()).toBe('dirty')
      await press('editor-mode-toggle')
      device.saveAsFails = null
      await done(device, 'TYPED MORE')
      expect(mode()).toBe('view')
      expect(saveState()).not.toBe('dirty')
      expect(device.savedAs).toEqual(['TYPED MORE'])
      expect(device.copies).toEqual({})
    })

    it('is left from there with [Discard]', async () => {
      const { device } = await start(origin)
      device.saveAsFails = CANCELLED
      await done(device, 'TYPED')
      await press('editor-back-btn')
      expect(asking()).not.toBeNull()
      await answerWith('discard')
      expect(byId('editor-header')).toBeNull()
      expect(device.copies).toEqual({})
    })

    it('stays in edit mode and says so when the file cannot be written', async () => {
      const { device } = await start(origin)
      device.saveAsFails = NO_ROOM
      await done(device, 'TYPED')
      expect(mode()).toBe('edit')
      expect(saveState()).toBe('dirty')
      expect(toast()!.textContent).toBe(translateMobile('en', 'saveStateFailed'))
      expect(toast()!.getAttribute('role')).toBe('alert')
      expect(device.copies).toEqual({ [docKey]: 'TYPED' })
    })

    it('does not take a failed write for the closed dialog before it', async () => {
      const { device } = await start(origin)
      device.saveAsFails = CANCELLED
      await done(device, 'TYPED')
      await press('editor-mode-toggle')
      device.saveAsFails = NO_ROOM
      await done(device, 'TYPED MORE')
      expect(mode()).toBe('edit')
      expect(toast()!.textContent).toBe(translateMobile('en', 'saveStateFailed'))
      expect(device.copies).toEqual({ [docKey]: 'TYPED MORE' })
    })

    it('says nothing of a dialog closed after the document was left', async () => {
      const { device } = await start(origin)
      device.saveAsFails = CANCELLED
      type('TYPED')
      const end = device.holdWriting()
      await press('editor-mode-toggle')
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      await press('editor-back-btn')
      for (let i = 0; i < 200 && !asking(); i++) await tooLate()
      await answerWith('discard')
      for (let i = 0; i < 200 && byId('editor-header'); i++) await tooLate()
      expect(byId('editor-header')).toBeNull()
      await end()
      expect(toast()?.textContent ?? '').not.toBe(translateMobile('en', 'doneSaveCancelled'))
    })
  },
)
