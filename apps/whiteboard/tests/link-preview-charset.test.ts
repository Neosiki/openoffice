/** The title of a page is read in the character set the page is written in. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const answer = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))
vi.mock('@genoffice/electron-utils/safe-remote-url', () => ({ fetchWithSsrfGuard: answer.fetch }))
vi.mock('@genoffice/electron-utils/fetch-image-bytes', () => ({ fetchImageBytes: vi.fn() }))

import { readWhiteboardLinkPreview } from '../src/main/link-preview'

// "가나" in EUC-KR
const EUC_KR = [0xb0, 0xa1, 0xb3, 0xaa]
const page = (head: string, title: readonly number[]) =>
  Uint8Array.from([
    ...new TextEncoder().encode(`<html><head>${head}<title>`),
    ...title,
    ...new TextEncoder().encode('</title></head></html>'),
  ])
const titleOf = async (contentType: string, bytes: Uint8Array) => {
  answer.fetch.mockResolvedValue(
    new Response(bytes as BodyInit, { headers: { 'content-type': contentType } }),
  )
  const preview = await readWhiteboardLinkPreview('https://example.com/')
  return preview.ok ? preview.title : preview.error
}

describe('the charset of a linked page', () => {
  beforeEach(() => answer.fetch.mockReset())

  it('is taken from the page when the header names none', async () => {
    for (const meta of [
      '<meta charset="euc-kr">',
      '<meta http-equiv="Content-Type" content="text/html; charset=euc-kr">',
    ])
      expect(await titleOf('text/html', page(meta, EUC_KR)), meta).toBe('가나')
  })

  it('is taken from the header first, and is UTF-8 when nobody names it', async () => {
    const utf8 = [...new TextEncoder().encode('가나')]
    expect(await titleOf('text/html; charset=euc-kr', page('', EUC_KR))).toBe('가나')
    expect(await titleOf('text/html; charset=utf-8', page('<meta charset="euc-kr">', utf8))).toBe(
      '가나',
    )
    expect(await titleOf('text/html', page('', utf8))).toBe('가나')
  })
})
