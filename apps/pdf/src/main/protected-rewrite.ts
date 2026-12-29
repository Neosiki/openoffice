/**
 * Rewriting a password-protected PDF into a new file that carries the same
 * protection (decision 0276): the translated and the bilingual PDF. The
 * source is opened in memory, the writer works on the plain bytes, and the
 * result is locked again under the source's own /Encrypt entries and file
 * key, so the same passwords open it under the same limits, whichever
 * password opened the source. The owner password is never needed for that.
 *
 * The plain bytes never leave this module except into `write`, and nothing
 * here touches the disk. Every step that could hand out an unlocked or a
 * wrongly locked file is checked, and a failed check is a
 * ProtectionNotKeptError: no result instead of a weaker one.
 */
import { isDeepStrictEqual } from 'node:util'
import { PDFDocument } from 'pdf-lib'
import type { PdfiumModule } from '../../../../packages/pdf2docx/src'
import { PdfLoadError, withPdfDocument } from '../../../../packages/pdf2docx/src/extract/pdfium'
import { pageFingerprint } from '../../../../packages/pdf-structure/src/tree/pdfium-doc'
import {
  canRelock,
  declaredProtection,
  decryptDocument,
  encryptDocumentWithOriginalProtection,
  type OriginalProtection,
} from './pdf-crypt'

/** the source's password and limits cannot be put on the result, so there is none */
export class ProtectionNotKeptError extends Error {
  constructor(why: string, options?: ErrorOptions) {
    super(`the PDF's password and restrictions cannot be kept on a rewritten copy: ${why}`, options)
    this.name = 'ProtectionNotKeptError'
  }
}

interface SecurityPdfium extends PdfiumModule {
  /** -1 for a document without encryption */
  _FPDF_GetSecurityHandlerRevision(doc: number): number
  _FPDF_GetDocPermissions(doc: number): number
  _FPDF_GetDocUserPermissions(doc: number): number
}

interface Reading {
  revision: number
  permissions: number
  userPermissions: number
  pages: string[]
}

/** what PDFium, an independent reader, sees of a file */
function readingOf(m: SecurityPdfium, bytes: Uint8Array, password: string | undefined): Reading {
  return withPdfDocument(
    m,
    bytes,
    (doc) => ({
      revision: m._FPDF_GetSecurityHandlerRevision(doc),
      permissions: m._FPDF_GetDocPermissions(doc) >>> 0,
      userPermissions: m._FPDF_GetDocUserPermissions(doc) >>> 0,
      pages: Array.from({ length: m._FPDF_GetPageCount(doc) }, (_, i) =>
        pageFingerprint(m, doc, i),
      ),
    }),
    password,
  )
}

function needsPassword(m: PdfiumModule, bytes: Uint8Array): boolean {
  try {
    return withPdfDocument(m, bytes, () => false)
  } catch (err) {
    if (err instanceof PdfLoadError && err.code === 'password-required') return true
    throw err
  }
}

export interface UnlockedSource {
  /** the document without its encryption; keep it in memory */
  plain: Uint8Array
  protection: OriginalProtection
  /** what the locked result has to match */
  source: Reading
}

/**
 * Open a protected source for rewriting; null when it has no protection.
 * Throws PdfLoadError when it does not open with `password` (or without one),
 * and ProtectionNotKeptError when it opens but could not be locked again.
 */
export async function unlockForRewrite(
  pdfium: PdfiumModule,
  bytes: Uint8Array,
  password?: string,
): Promise<UnlockedSource | null> {
  const m = pdfium as SecurityPdfium
  const plainSource = withPdfDocument(
    m,
    bytes,
    (doc) => m._FPDF_GetSecurityHandlerRevision(doc) === -1,
    password,
  )
  if (plainSource) return null
  const opened = await decryptDocument(bytes, password ?? '').catch((cause: unknown) => {
    throw new ProtectionNotKeptError('its encryption cannot be undone here', { cause })
  })
  if (opened.protection === undefined || !canRelock(opened)) {
    throw new ProtectionNotKeptError('its encryption cannot be written back')
  }
  const source = readingOf(m, bytes, password)
  const plain = readingOf(m, opened.bytes, undefined)
  if (plain.revision !== -1 || !isDeepStrictEqual(plain.pages, source.pages)) {
    throw new ProtectionNotKeptError('its pages do not read the same without the encryption')
  }
  return { plain: opened.bytes, protection: opened.protection, source }
}

/** `pdf` (plain) locked under the source's protection, checked by reading it back */
async function relock(
  m: SecurityPdfium,
  pdf: Uint8Array,
  bytes: Uint8Array,
  password: string | undefined,
  unlocked: UnlockedSource,
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdf, { updateMetadata: false })
  await doc.flush()
  encryptDocumentWithOriginalProtection(doc, unlocked.protection)
  const locked = await doc.save({ useObjectStreams: false, updateFieldAppearances: false })

  // the same entries and file ID: the password nobody typed here works as well
  // (a source without an ID, possible from revision 5 on, gets a fresh one)
  const before = declaredProtection(bytes)
  const after = declaredProtection(locked)
  if (
    !isDeepStrictEqual(after?.entries, before?.entries) ||
    (before?.fileId.length && !isDeepStrictEqual(after?.fileId, before.fileId))
  ) {
    throw new ProtectionNotKeptError('the result does not carry the same protection')
  }
  const out = readingOf(m, locked, password)
  const { source } = unlocked
  if (
    out.revision !== source.revision ||
    out.permissions !== source.permissions ||
    out.userPermissions !== source.userPermissions ||
    needsPassword(m, locked) !== needsPassword(m, bytes)
  ) {
    throw new ProtectionNotKeptError('the result does not open like the source')
  }
  if (!isDeepStrictEqual(out.pages, readingOf(m, pdf, undefined).pages)) {
    throw new ProtectionNotKeptError('the locked result does not read like the written one')
  }
  return locked
}

/**
 * Run `write` on the plain bytes of `bytes` and return its result under the
 * source's own protection. An unprotected source goes through untouched: the
 * writer gets the same bytes and its result comes back as it is.
 */
export async function rewriteKeepingProtection<T extends { pdf: Uint8Array }>(
  pdfium: PdfiumModule,
  bytes: Uint8Array,
  password: string | undefined,
  write: (plain: Uint8Array) => Promise<T>,
): Promise<T> {
  const unlocked = await unlockForRewrite(pdfium, bytes, password)
  if (unlocked === null) return write(bytes)
  const result = await write(unlocked.plain)
  let pdf: Uint8Array
  try {
    pdf = await relock(pdfium as SecurityPdfium, result.pdf, bytes, password, unlocked)
  } catch (err) {
    if (err instanceof ProtectionNotKeptError) throw err
    throw new ProtectionNotKeptError('locking the result failed', { cause: err })
  }
  return { ...result, pdf }
}
