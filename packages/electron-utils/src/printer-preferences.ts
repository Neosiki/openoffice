/// Opens the operating system's own "Printing preferences" window for a printer.
/// Stapling, trays, hole punching and the like live in the driver, which draws
/// that window itself; webContents.print has no field for any of them. What the
/// user picks there becomes their default for that printer in every program, and
/// Chromium starts a silent job from those defaults. Windows only.
import { execFile, spawn } from 'node:child_process'
import { join } from 'node:path'
import { decodeCommandOutput } from './console-output'

export type PrinterPreferencesResult = { ok: true } | { ok: false; error: string }

const DEFAULT_PRINTER_KEY = 'HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Windows'

/** `    Device    REG_SZ    Office Canon,winspool,Ne01:` → `Office Canon`. */
export function parseDefaultPrinter(output: string): string | null {
  const match = /^\s*Device\s+REG_SZ\s+(.+),[^,\r\n]*,[^,\r\n]*$/m.exec(output.replace(/\r/g, ''))
  return match?.[1]?.trim() || null
}

/**
 * The command line after rundll32.exe. PrintUIEntry reads its own command line
 * and wants the name in plain quotes, so the caller passes these verbatim. A
 * name that could close the quote or start another line is refused.
 */
export function printerPreferencesArgs(printer: string): string[] | null {
  // eslint-disable-next-line no-control-regex
  if (printer.trim() === '' || /["\u0000-\u001f]/.test(printer)) return null
  return ['printui.dll,PrintUIEntry', '/e', '/n', `"${printer}"`]
}

export interface PrinterPreferencesDeps {
  platform: NodeJS.Platform
  /** the `reg query` output holding the user's default printer */
  readDefaultPrinter(): Promise<string>
  /** resolves once the window's process has started, not when it closes */
  launch(args: string[]): Promise<void>
}

const systemProgram = (name: string) =>
  join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', name)

const systemDeps: PrinterPreferencesDeps = {
  platform: process.platform,
  readDefaultPrinter: () =>
    new Promise((resolve, reject) => {
      execFile(
        systemProgram('reg.exe'),
        ['query', DEFAULT_PRINTER_KEY, '/v', 'Device'],
        { encoding: 'buffer', windowsHide: true, timeout: 5000 },
        (err, stdout) => (err ? reject(err) : resolve(decodeCommandOutput(stdout))),
      )
    }),
  launch: (args) =>
    new Promise((resolve, reject) => {
      const child = spawn(systemProgram('rundll32.exe'), args, {
        stdio: 'ignore',
        windowsVerbatimArguments: true,
      })
      child.once('error', reject)
      child.once('spawn', () => {
        child.unref()
        resolve()
      })
    }),
}

/**
 * `deviceName` is what the print dialog holds ('' = the OS default printer).
 * A named printer has to be one the OS listed: the name comes from a renderer.
 */
export async function openPrinterPreferences(
  deviceName: unknown,
  installed: readonly string[],
  deps: PrinterPreferencesDeps = systemDeps,
): Promise<PrinterPreferencesResult> {
  if (deps.platform !== 'win32') return { ok: false, error: 'not supported on this system' }
  if (typeof deviceName !== 'string') return { ok: false, error: 'no printer' }
  try {
    const printer =
      deviceName === '' ? parseDefaultPrinter(await deps.readDefaultPrinter()) : deviceName
    if (!printer) return { ok: false, error: 'no default printer' }
    if (deviceName !== '' && !installed.includes(printer)) {
      return { ok: false, error: 'unknown printer' }
    }
    const args = printerPreferencesArgs(printer)
    if (!args) return { ok: false, error: 'unsupported printer name' }
    await deps.launch(args)
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}
