import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPrintLayoutBridge } from '../src/print-layout-bridge'
import {
  openPrinterPreferences,
  parseDefaultPrinter,
  printerPreferencesArgs,
  type PrinterPreferencesDeps,
} from '../src/printer-preferences'

const regOutput = (device: string) =>
  `\r\nHKEY_CURRENT_USER\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Windows\r\n    Device    REG_SZ    ${device}\r\n\r\n`

function fakeDeps(over: Partial<PrinterPreferencesDeps> = {}) {
  return {
    platform: 'win32' as NodeJS.Platform,
    readDefaultPrinter: vi.fn(async () => regOutput('Office (USB001),winspool,Ne01:')),
    launch: vi.fn(async () => undefined),
    ...over,
  }
}

describe('default printer', () => {
  it('reads the name in front of the driver and port', () => {
    expect(parseDefaultPrinter(regOutput('Office (USB001),winspool,Ne01:'))).toBe('Office (USB001)')
    expect(parseDefaultPrinter(regOutput('\\\\srv\\Canon iR,winspool,Ne02:'))).toBe(
      '\\\\srv\\Canon iR',
    )
  })

  it('is null when none is set', () => {
    expect(parseDefaultPrinter(regOutput(',winspool,'))).toBeNull()
    expect(parseDefaultPrinter('')).toBeNull()
  })
})

describe('printer preferences', () => {
  it('opens the window of the named printer', async () => {
    const deps = fakeDeps()
    await expect(
      openPrinterPreferences('\\\\srv\\Canon iR', ['PDF', '\\\\srv\\Canon iR'], deps),
    ).resolves.toEqual({ ok: true })
    expect(deps.launch).toHaveBeenCalledWith([
      'printui.dll,PrintUIEntry',
      '/e',
      '/n',
      '"\\\\srv\\Canon iR"',
    ])
    expect(deps.readDefaultPrinter).not.toHaveBeenCalled()
  })

  it("resolves '' to the user's default printer", async () => {
    const deps = fakeDeps()
    await expect(openPrinterPreferences('', [], deps)).resolves.toEqual({ ok: true })
    expect(deps.launch).toHaveBeenCalledWith(printerPreferencesArgs('Office (USB001)'))
  })

  it('starts nothing for a printer the system did not list, or a name that breaks the quotes', async () => {
    const deps = fakeDeps()
    const bad = 'x" /dl /n "Office'
    await expect(openPrinterPreferences('Gone', ['Office'], deps)).resolves.toMatchObject({
      ok: false,
    })
    await expect(openPrinterPreferences(bad, [bad], deps)).resolves.toMatchObject({ ok: false })
    await expect(openPrinterPreferences({ name: 'Office' }, ['Office'], deps)).resolves.toEqual({
      ok: false,
      error: 'no printer',
    })
    expect(deps.launch).not.toHaveBeenCalled()
  })

  it('reports a missing default printer and a failed start', async () => {
    const none = fakeDeps({ readDefaultPrinter: async () => regOutput(',winspool,') })
    await expect(openPrinterPreferences('', [], none)).resolves.toEqual({
      ok: false,
      error: 'no default printer',
    })
    const broken = fakeDeps({
      launch: async () => {
        throw new Error('ENOENT')
      },
    })
    await expect(openPrinterPreferences('A', ['A'], broken)).resolves.toEqual({
      ok: false,
      error: 'ENOENT',
    })
  })

  it('does nothing outside Windows', async () => {
    const deps = fakeDeps({ platform: 'darwin' })
    await expect(openPrinterPreferences('A', ['A'], deps)).resolves.toMatchObject({ ok: false })
    expect(deps.launch).not.toHaveBeenCalled()
  })
})

describe('bridge', () => {
  const platform = process.platform
  const setPlatform = (value: string) => Object.defineProperty(process, 'platform', { value })
  afterEach(() => setPlatform(platform))
  const ipc = (invoke: (...args: unknown[]) => Promise<unknown>) => ({
    invoke: vi.fn(invoke),
    on: vi.fn(),
    removeListener: vi.fn(),
  })

  it('offers the call on Windows only', async () => {
    setPlatform('win32')
    const calls = ipc(async () => ({ ok: true }))
    const bridge = createPrintLayoutBridge(calls, 'docs')
    await expect(bridge.openPrinterPreferences?.('Office')).resolves.toEqual({ ok: true })
    expect(calls.invoke).toHaveBeenCalledWith('print-layout:printer-preferences', 'Office')
    for (const other of ['darwin', 'linux']) {
      setPlatform(other)
      expect(createPrintLayoutBridge(calls, 'docs').openPrinterPreferences).toBeUndefined()
    }
  })

  it('reads a main process that does not answer as a failure', async () => {
    setPlatform('win32')
    const bridge = createPrintLayoutBridge(
      ipc(async () => {
        throw new Error('No handler registered')
      }),
      'docs',
    )
    await expect(bridge.openPrinterPreferences?.('')).resolves.toEqual({
      ok: false,
      error: 'No handler registered',
    })
  })
})
