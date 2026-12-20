import { describe, expect, it } from 'vitest'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import {
  fontDirs,
  parseFontconfigDirs,
  parseWindowsRegistryFonts,
  systemFontFiles,
  xdgUserFontDir,
} from '../src/sfnt'

const linux = process.platform === 'linux'

describe('xdgUserFontDir', () => {
  it('prefers XDG_DATA_HOME and appends fonts', () => {
    expect(xdgUserFontDir('/tmp/xdg-data')).toBe(join('/tmp/xdg-data', 'fonts'))
  })

  it('falls back to ~/.local/share when XDG_DATA_HOME is unset or empty', () => {
    const fallback = join(homedir(), '.local', 'share', 'fonts')
    expect(xdgUserFontDir('')).toBe(fallback)
    expect(xdgUserFontDir(undefined)).toBe(
      process.env.XDG_DATA_HOME ? join(process.env.XDG_DATA_HOME, 'fonts') : fallback,
    )
  })
})

describe('fontDirs', () => {
  it('scans the per-user XDG font dir on Linux', () => {
    if (!linux) return
    // Regression: dropping this dir left families installed "for the current user" (KDE/
    // GNOME installers, manual copies) unknown to metrics while fontconfig still drew them,
    // so layout fell back to heuristic advances and CJK glyphs overlapped their neighbours.
    const dirs = fontDirs()
    expect(dirs).toContain(xdgUserFontDir())
    // legacy per-user dir stays as well, system dirs come first so bundled same-name faces win
    expect(dirs).toContain(join(homedir(), '.fonts'))
    expect(dirs.indexOf('/usr/share/fonts')).toBeLessThan(dirs.indexOf(xdgUserFontDir()))
  })
})

/** `text` as `reg export` writes a REG_EXPAND_SZ value: UTF-16LE bytes with a closing NUL, wrapped */
function expandSz(name: string, text: string): string {
  const bytes = [...Buffer.from(`${text}\0`, 'utf16le')].map((b) => b.toString(16).padStart(2, '0'))
  const lines: string[] = []
  let line = `"${name}"=hex(2):`
  for (const [i, byte] of bytes.entries()) {
    const part = i < bytes.length - 1 ? `${byte},` : byte
    if (line.length + part.length > 76) {
      lines.push(`${line}\\`)
      line = '  '
    }
    line += part
  }
  lines.push(line)
  return lines.join('\r\n')
}

describe('parseWindowsRegistryFonts', () => {
  const key = 'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts'
  const exported = (...values: string[]) =>
    ['\uFEFFWindows Registry Editor Version 5.00', '', `[${key}]`, ...values, '', ''].join('\r\n')

  it('resolves bare file names under the fonts folder and keeps absolute paths', () => {
    const text = exported(
      '@="default value.ttf"',
      '"Malgun Gothic (TrueType)"="malgun.ttf"',
      '"Batang & Gungsuh (TrueType)"="batang.ttc"',
      '"Hancom Batang (TrueType)"="C:\\\\Program Files\\\\Hnc\\\\Shared\\\\TTF\\\\HBATANG.TTF"',
      '"Network Font (TrueType)"="\\\\\\\\server\\\\fonts\\\\net.otf"',
      '"Duplicate (TrueType)"="MALGUN.TTF"',
      '"Quoted \\"Name\\" = odd (TrueType)"="odd.ttf"',
      '"Not A Font"="readme.txt"',
      '"Bitmap"="COURE.FON"',
      '"A Number"=dword:00000001',
      '"Binary Value"=hex:01,02',
    )
    expect(parseWindowsRegistryFonts(text, 'C:\\Windows\\Fonts')).toEqual([
      'C:\\Windows\\Fonts\\malgun.ttf',
      'C:\\Windows\\Fonts\\batang.ttc',
      'C:\\Program Files\\Hnc\\Shared\\TTF\\HBATANG.TTF',
      '\\\\server\\fonts\\net.otf',
      'C:\\Windows\\Fonts\\odd.ttf',
    ])
  })

  it('keeps a path in Hangul', () => {
    // `reg query` printed this value as `C:\?? ??\?? ??.ttf` on an English Windows
    const text = exported('"시험 글꼴 (TrueType)"="C:\\\\글꼴 시험\\\\맑은 시험.ttf"')
    expect(parseWindowsRegistryFonts(text, 'C:\\Windows\\Fonts')).toEqual([
      'C:\\글꼴 시험\\맑은 시험.ttf',
    ])
  })

  it('expands the variables of a REG_EXPAND_SZ value, and skips it when one is not set', () => {
    // copied from a `reg export` on Windows Server 2025
    const fromWindows = [
      '"Probe Expand (TrueType)"=hex(2):25,00,53,00,79,00,73,00,74,00,65,00,6d,00,52,\\',
      '  00,6f,00,6f,00,74,00,25,00,5c,00,46,00,6f,00,6e,00,74,00,73,00,5c,00,61,00,\\',
      '  72,00,69,00,61,00,6c,00,2e,00,74,00,74,00,66,00,00,00',
    ].join('\r\n')
    const text = exported(
      fromWindows,
      expandSz('Per User (TrueType)', '%localappdata%\\Microsoft\\Windows\\Fonts\\글꼴.otf'),
      expandSz('Bare Name (TrueType)', 'bare.ttf'),
      expandSz('Unset (TrueType)', '%NoSuchVariable%\\lost.ttf'),
      '"Plain String (TrueType)"="%SystemRoot%\\\\literal.ttf"',
    )
    const env = { SYSTEMROOT: 'D:\\WinNT', LocalAppData: 'C:\\Users\\민지\\AppData\\Local' }
    expect(parseWindowsRegistryFonts(text, 'D:\\WinNT\\Fonts', env)).toEqual([
      'D:\\WinNT\\Fonts\\arial.ttf',
      'C:\\Users\\민지\\AppData\\Local\\Microsoft\\Windows\\Fonts\\글꼴.otf',
      'D:\\WinNT\\Fonts\\bare.ttf',
      // a REG_SZ value is a file name as written: Windows expands REG_EXPAND_SZ alone
      'D:\\WinNT\\Fonts\\%SystemRoot%\\literal.ttf',
    ])
  })

  it("reads the key's own values and not those of its subkeys", () => {
    const text = [
      exported('"Arial (TrueType)"="arial.ttf"').trimEnd(),
      '',
      `[${key}\\Microsoft.WindowsTerminal_1.23.20211.0_x64__8wekyb3d8bbwe]`,
      '"CascadiaCode.ttf"="C:\\\\Program Files\\\\WindowsApps\\\\Terminal\\\\CascadiaCode.ttf"',
      '',
    ].join('\r\n')
    expect(parseWindowsRegistryFonts(text, 'C:\\Windows\\Fonts')).toEqual([
      'C:\\Windows\\Fonts\\arial.ttf',
    ])
  })

  it('reads nothing from text that is not an export', () => {
    expect(parseWindowsRegistryFonts('', 'C:\\Windows\\Fonts')).toEqual([])
    expect(
      parseWindowsRegistryFonts(
        '    Arial (TrueType)    REG_SZ    arial.ttf',
        'C:\\Windows\\Fonts',
      ),
    ).toEqual([])
  })
})

describe('parseFontconfigDirs', () => {
  const xml = `<?xml version="1.0"?>
<fontconfig>
  <!-- <dir>/commented/out</dir> -->
  <dir>/opt/fonts</dir>
  <dir prefix="xdg">fonts-extra</dir>
  <dir>~/my-fonts</dir>
  <dir prefix="cwd">relative</dir>
  <dir>relative-without-prefix</dir>
</fontconfig>`

  it('lists absolute, xdg and home directories and skips comments and relative ones', () => {
    expect(parseFontconfigDirs(xml, '/home/u', '/data')).toEqual([
      '/opt/fonts',
      join('/data', 'fonts-extra'),
      join('/home/u', 'my-fonts'),
    ])
    expect(parseFontconfigDirs(xml, '/home/u', '')[1]).toBe(
      join('/home/u', '.local', 'share', 'fonts-extra'),
    )
  })
})

describe('systemFontFiles depth', () => {
  it('finds fonts nested deeper than two folders and survives a symlink loop', () => {
    if (!linux) return
    const root = mkdtempSync(join(tmpdir(), 'ieum-font-depth-'))
    const prev = process.env.XDG_DATA_HOME
    try {
      const deep = join(root, 'fonts', 'vendor', 'family', 'static', 'ttf')
      mkdirSync(deep, { recursive: true })
      writeFileSync(join(deep, 'Deep.ttf'), 'x')
      symlinkSync(join(root, 'fonts'), join(root, 'fonts', 'vendor', 'loop'))
      process.env.XDG_DATA_HOME = root
      const files = [...systemFontFiles()]
      expect(files.filter((f) => f.endsWith('Deep.ttf'))).toEqual([join(deep, 'Deep.ttf')])
    } finally {
      if (prev === undefined) delete process.env.XDG_DATA_HOME
      else process.env.XDG_DATA_HOME = prev
      rmSync(root, { recursive: true, force: true })
    }
  })
})
