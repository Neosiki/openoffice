import { describe, expect, it } from 'vitest'
import { PASTE_FORMAT_LABEL, SLIDE_PASTE_MODE, pasteFormats } from '../src/renderer/paste-special'

describe('Paste Special formats', () => {
  it('a copied slide pastes with the destination theme first, then its own formatting, then as a picture', () => {
    const formats = pasteFormats({ source: 'slide', image: false, text: false, html: false }, false)
    expect(formats).toEqual(['slide-theme', 'slide-source', 'slide-picture'])
    expect(formats.map((f) => SLIDE_PASTE_MODE[f])).toEqual(['theme', 'source', 'picture'])
  })

  it('copied objects paste as objects, or as the picture that rides along with the copy', () => {
    expect(
      pasteFormats({ source: 'elements', image: true, text: false, html: false }, false),
    ).toEqual(['object', 'picture'])
    expect(
      pasteFormats({ source: 'elements', image: false, text: true, html: false }, false),
    ).toEqual(['object'])
  })

  it('what another app copied pastes as a picture, as plain text, or either', () => {
    const from = (image: boolean, text: boolean, html = false) =>
      pasteFormats({ source: 'external', image, text, html }, false)
    expect(from(true, false)).toEqual(['picture'])
    expect(from(false, true)).toEqual(['text'])
    expect(from(true, true)).toEqual(['picture', 'text'])
    expect(from(false, false)).toEqual([])
    // a sheet's cells: as they are first, the way a plain paste takes them
    expect(from(true, true, true)).toEqual(['html', 'picture', 'text'])
  })

  it('text goes into the text being edited, with its formatting first; anything else lands on the slide', () => {
    expect(
      pasteFormats({ source: 'external', image: true, text: true, html: false }, true),
    ).toEqual(['html', 'text'])
    expect(
      pasteFormats({ source: 'elements', image: true, text: false, html: false }, true),
    ).toEqual(['object', 'picture'])
    expect(
      pasteFormats({ source: 'slide', image: false, text: false, html: false }, true),
    ).toHaveLength(3)
  })

  it('every format has a label', () => {
    for (const format of [
      'slide-theme',
      'slide-source',
      'slide-picture',
      'object',
      'picture',
      'html',
      'text',
    ] as const)
      expect(PASTE_FORMAT_LABEL[format]).toBeTruthy()
  })
})
