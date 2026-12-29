// How PDFs are looked at, remembered on the device.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  FIRST_PDF_LOOK,
  getPdfLook,
  PDF_LOOK_KEY,
  readPdfLook,
  setPdfLook,
  subscribePdfLook,
} from '../src/renderer/editors/pdf/view/look/lookPrefs'

beforeEach(() => window.localStorage.clear())
afterEach(() => vi.restoreAllMocks())

describe('the remembered way to look at a PDF', () => {
  it('begins with the white pages one below the other', () => {
    expect(getPdfLook()).toEqual({ view: 'pages', spread: 'one', flow: 'down', paper: 'white' })
  })

  it('keeps what was chosen and tells whoever shows it', () => {
    const heard = vi.fn()
    const stop = subscribePdfLook(heard)
    setPdfLook({ spread: 'cover' })
    setPdfLook({ paper: 'dark' })
    stop()
    setPdfLook({ flow: 'across' })
    expect(heard).toHaveBeenCalledTimes(2)
    expect(readPdfLook(window.localStorage.getItem(PDF_LOOK_KEY))).toEqual({
      view: 'pages',
      spread: 'cover',
      flow: 'across',
      paper: 'dark',
    })
    expect(getPdfLook()).toBe(getPdfLook())
  })

  it('takes the first value for one it cannot read, and keeps the others', () => {
    expect(readPdfLook('{"view":"text","spread":"three","flow":7}')).toEqual({
      ...FIRST_PDF_LOOK,
      view: 'text',
    })
    for (const raw of ['', 'null', '"x"', '{"view"', '[]'])
      expect(readPdfLook(raw), raw).toEqual(FIRST_PDF_LOOK)
  })

  it('lasts while the app runs on a device that keeps nothing', () => {
    const refuse = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    setPdfLook({ view: 'text' })
    expect(getPdfLook().view).toBe('text')
    refuse.mockRestore()
    setPdfLook({ view: 'pages' })
    expect(getPdfLook().view).toBe('pages')
  })
})
