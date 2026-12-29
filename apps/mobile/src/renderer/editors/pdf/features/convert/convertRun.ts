// Making the file: the document as it is now, one conversion, and one ZIP for pictures of several
// pages. No React; the sheet shows what comes back.
import type { ConvertedPage, ConvertFailure, ConvertFormat } from '../../../../tools/convert'
import type { PdfToolsEngine, ToolResultFile } from '../../../../tools/engine/types'
import type { MobileStringKey } from '../../../../i18n/strings'
import type { PdfOpenedDocument } from '../../view'

export type ConvertChoice = Extract<ConvertFormat, 'docx' | 'xlsx' | 'png' | 'txt'>

export interface Converted {
  readonly file: ToolResultFile
  /** Pages a Word file holds as pictures, by the number the person sees. */
  readonly asPictures: readonly number[]
  /** Pages that are not in the file. */
  readonly leftOut: readonly number[]
}

export type ConvertEnd =
  | { readonly ok: true; readonly made: Converted }
  | { readonly ok: false; readonly reason: ConvertFailure }

export interface ConvertRequest {
  readonly name: string
  readonly bytes: Uint8Array
  readonly password: string | undefined
  readonly format: ConvertChoice
  /** "1-3, 5"; undefined for all of them. */
  readonly pages: string | undefined
}

export async function runConvert(
  engine: PdfToolsEngine,
  { name, bytes, password, format, pages }: ConvertRequest,
  onProgress: (done: number, total: number) => void,
): Promise<ConvertEnd> {
  const file = { name, mime: 'application/pdf', readBytes: async () => bytes }
  const options = { format, ...(pages ? { pages } : {}), ...(password ? { password } : {}) }
  const outcome = await engine.convert(file, options, onProgress)
  if (!outcome.ok) return outcome
  const lacking = outcome.pages.filter(({ status }) => status !== 'ok')
  // of a page that is lost there is no picture either
  const isPicture = ({ status }: ConvertedPage) => format === 'docx' && status !== 'lost'
  const asPictures = lacking.filter(isPicture).map(({ page }) => page)
  const leftOut = lacking.filter((page) => !isPicture(page)).map(({ page }) => page)
  const { files } = outcome
  if (files.length === 1) return { ok: true, made: { file: files[0]!, asPictures, leftOut } }
  try {
    const zip = await engine.zip(files, `${name.replace(/\.pdf$/i, '') || 'document'}.zip`)
    return { ok: true, made: { file: zip, asPictures, leftOut } }
  } catch (err) {
    const reason = (err as { reason?: ConvertFailure } | null)?.reason
    return { ok: false, reason: reason ?? 'failed' }
  }
}

/** What the sheet says of a conversion that made nothing; stopping has its own message. */
export function convertFailureKey(reason: Exclude<ConvertFailure, 'stopped'>): MobileStringKey {
  switch (reason) {
    case 'no-text':
      return 'pdfConvertNoText'
    case 'bad-pages':
      return 'pdfToolsErrRange'
    case 'wrong-password':
      return 'pdfToolsErrWrongPassword'
    case 'too-large':
      return 'pdfToolsTooLargeForDevice'
    default:
      return 'pdfToolsErrFailed'
  }
}

/** The "copy text and pictures" bit of a protected document, as PDF.js numbers it. */
const COPYING = 0x10

/** The document's author does not let its text and pictures be taken out, and it was not opened as theirs. */
export async function copyingDenied(
  model: Pick<PdfOpenedDocument, 'encrypted' | 'lock' | 'proxy'>,
): Promise<boolean> {
  if (!model.encrypted || model.lock?.unlockedAsOwner) return false
  const allowed = await model.proxy.getPermissions().catch(() => null)
  return allowed !== null && !allowed.includes(COPYING)
}
