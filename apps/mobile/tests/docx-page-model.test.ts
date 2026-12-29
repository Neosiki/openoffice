// What the page view takes from a Word file's headers: pictures the file holds and text watermarks,
// never an address outside it.
import type { HfImage } from '@genoffice/docx-engine'
import { describe, expect, it } from 'vitest'
import type { DocxParsed } from '../src/renderer/editors/docx/contract'
import { docxPageModel } from '../src/renderer/editors/docx/page/pageModel'

const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
const watermark = (dataUrl = ''): HfImage => ({
  dataUrl,
  floating: true,
  behind: true,
  widthPx: 400,
  heightPx: 100,
  rotationDeg: 315,
  wordArt: { text: '대외비', colorHex: 'C0C0C0', opacity: 0.5 },
})
const images: HfImage[] = [
  { dataUrl: PIXEL },
  watermark(),
  watermark('https://example.invalid/mark.png'),
  { dataUrl: 'https://example.invalid/logo.png' },
  { dataUrl: '' },
]

const parsed = {
  blocks: [],
  styles: new Map(),
  footnotes: [],
  endnotes: [],
  headerImages: images,
  footerImages: images,
  hfParts: { rId1: { text: '', paras: [], images } },
} as unknown as DocxParsed

describe('the pictures of a header or footer', () => {
  it('keep a text watermark, and nothing the file does not hold', () => {
    const { hf, hfParts } = docxPageModel(parsed).preview
    const kept = [images[0], images[1]]
    expect(hf.images?.header).toEqual(kept)
    expect(hf.images?.footer).toEqual(kept)
    expect(hfParts.rId1?.images).toEqual(kept)
  })
})
