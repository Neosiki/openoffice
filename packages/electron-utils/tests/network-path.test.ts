import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { isOnAnotherHost } from '../src/network-path'

const DOCUMENT = 'C:\\work\\menu.md'

describe('a path on another computer', () => {
  it.each([
    '\\\\host\\share\\x.png',
    '//host/share/x.png',
    '\\/host/share/x.png',
    '\\\\?\\UNC\\host\\share\\x.png',
    '\\\\.\\pipe\\x.png',
  ])('is %s', (path) => {
    expect(isOnAnotherHost(path, [DOCUMENT], 'win32')).toBe(true)
  })

  it('is none on a drive, or on a share a known file lies on', () => {
    expect(isOnAnotherHost('D:\\pictures\\x.png', [DOCUMENT], 'win32')).toBe(false)
    const shared = [DOCUMENT, '//host/share/menu.md']
    expect(isOnAnotherHost('\\\\Host\\share\\pictures\\x.png', shared, 'win32')).toBe(false)
    expect(isOnAnotherHost('\\\\host\\other\\x.png', shared, 'win32')).toBe(true)
    expect(isOnAnotherHost('\\\\host2\\share\\x.png', shared, 'win32')).toBe(true)
  })

  it('is none where a path has no hosts', () => {
    expect(isOnAnotherHost('//host/share/x.png', ['/home/me/menu.md'], 'linux')).toBe(false)
  })
})

/** The handlers need a running Electron: only the order of their lines is looked at */
describe('the pictures of an open document', () => {
  const bodyOf = (path: string, start: string) => {
    const text = readFileSync(fileURLToPath(new URL(`../../../${path}`, import.meta.url)), 'utf8')
    const from = text.indexOf(start)
    expect(from).toBeGreaterThan(-1)
    return text.slice(from, text.indexOf('\n}', from))
  }

  it.each([
    ['apps/markdown/src/main/markdown-main.ts', 'function registerImageProtocol', 'existsSync('],
    ['apps/html/src/main/html-main.ts', 'async function serveHtmlAsset', 'await stat('],
  ])('are asked about before the disk is: %s', (path, start, look) => {
    const body = bodyOf(path, start)
    const asked = body.indexOf('isOnAnotherHost(')
    expect(asked).toBeGreaterThan(-1)
    expect(body.indexOf(look)).toBeGreaterThan(asked)
  })
})
