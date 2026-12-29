/**
 * Korean letters for PDFs that name a font but do not carry it, as many older
 * Korean documents do. PDFium's wasm brings Latin faces only and would leave
 * such text out of a picture, while the screen (PDF.js) shows it in a font of
 * the phone. The app's own Korean fonts stand in; they are read from the app
 * the first time a page asks, and Chinese and Japanese have none.
 */
import {
  HANGUL_CHARSET,
  installSystemFonts,
  type FontHookPdfium,
  type MissingFont,
} from '../../../../../../packages/print-layout/src/system-fonts'
import { bundledSfnt } from '../../editors/pdf/engine/fonts'

/** serif names; such PDFs often leave the serif flag out */
const SERIF_NAME = /myeong|myung|myoung|batang|serif|명조|바탕/i
const SANS_NAME = /sans/i

const isSerif = ({ name, serif }: MissingFont): boolean =>
  !SANS_NAME.test(name) && (serif || SERIF_NAME.test(name))

export class KoreanFonts {
  /** a page was drawn without its Korean letters: `load`, open the document again, draw it again */
  wanted = false
  private faces: { serif: Uint8Array; sans: Uint8Array } | null = null
  private drawing = false

  constructor(m: FontHookPdfium) {
    installSystemFonts(m, (font) => {
      if (!this.drawing || font.charset !== HANGUL_CHARSET) return null
      if (this.faces) return isSerif(font) ? this.faces.serif : this.faces.sans
      this.wanted = true
      return null
    })
  }

  async load(): Promise<void> {
    const [serif, sans] = await Promise.all([bundledSfnt('font:serif'), bundledSfnt('font:sans')])
    this.faces = { serif, sans }
    this.wanted = false
  }

  /** the fonts are there for `draw` only: PDFium reads text for the other tools as it always has */
  async during<T>(draw: () => Promise<T>): Promise<T> {
    this.drawing = true
    try {
      return await draw()
    } finally {
      this.drawing = false
    }
  }
}

const fontsOf = new WeakMap<object, KoreanFonts>()

/** PDFium asks one place for fonts, for as long as it lives */
export function koreanFontsOf(m: object): KoreanFonts {
  let fonts = fontsOf.get(m)
  if (!fonts) fontsOf.set(m, (fonts = new KoreanFonts(m as FontHookPdfium)))
  return fonts
}
