/**
 * The translated and the bilingual PDF of a protected source (decision 0276):
 * written by the real writer and real PDFium from a fake stored translation,
 * for every encryption of the standard handler and every way the source can
 * be opened. The result must open with the same passwords under the same
 * limits, and no unlocked copy may reach the disk.
 */
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PDFDocument, PDFName } from 'pdf-lib'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { buildPdf, loadPdfium } from '../../../packages/pdf-structure/tests/helpers/fixtures'
import {
  PdfLoadError,
  withPdfDocument,
  type PdfiumModule,
} from '../../../packages/pdf2docx/src/extract/pdfium'
import { ResultStore } from '../../../packages/pdf-structure/src/store'
import { translationBlockKeys } from '../../../packages/pdf-structure/src/store/keys'
import { translationUnits } from '../../../packages/pdf-structure/src/translate'
import { runsText } from '../../../packages/pdf-structure/src/tree/inline'
import { declaredProtection } from '../../pdf/src/main/pdf-crypt'
import {
  ProtectionNotKeptError,
  rewriteKeepingProtection,
} from '../../pdf/src/main/protected-rewrite'
import { hbSubsetWasmPath } from '../../pdf/src/main/wasm-path'
import { CIPHER_REVISIONS, lockedPdf, type Cipher } from '../../pdf/tests/helpers/protected-pdf'
import {
  aiReadingsFromStore,
  runStructureJob,
  translationsFromStore,
  type JobDeps,
} from '../src/main/pdf-structure/jobs'
import {
  errorMessageOf,
  type TreeJobValue,
  type WriteBackJobValue,
} from '../src/main/pdf-structure/protocol'
import type { PdfTranslatedPdfReport } from '../../pdf/src/shared/ipc'

const latinFont = readFileSync(
  join(__dirname, '../../docs/src/renderer/fonts/LiberationSans-Regular.ttf'),
)
const pdfFixture = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(join(__dirname, '../../pdf/tests/fixtures', name)))

const HEADING = 'Annual Report Summary'
const BODY = 'The quick brown fox jumps over the lazy dog near the river bank.'
const DE: Record<string, string> = {
  [HEADING]: 'Jahresbericht Zusammenfassung',
  [BODY]: 'Der schnelle braune Fuchs springt am Flussufer.',
}
const USER = 'reader-7Qx'
const OWNER = 'boss-9Zk'

interface Security extends PdfiumModule {
  _FPDF_GetSecurityHandlerRevision(doc: number): number
  _FPDF_GetDocPermissions(doc: number): number
  _FPDF_GetDocUserPermissions(doc: number): number
  _FPDFText_GetText(tp: number, start: number, n: number, buf: number): number
}

let plain: Uint8Array
let m: Security
let dir: string
let userData: string

const deps = (): JobDeps => ({
  pdfium: loadPdfium,
  ocr: () => null,
  aiReadings: aiReadingsFromStore(userData),
  translations: translationsFromStore(userData),
  hbSubsetWasm: () => readFile(hbSubsetWasmPath()).then((b) => new Uint8Array(b)),
  writebackFontLocator: () => latinFont,
})

/** what a reader opening `pdf` with `password` gets; 'locked' when it does not open */
function read(pdf: Uint8Array, password?: string) {
  try {
    return withPdfDocument(
      m,
      pdf,
      (doc) => {
        const page = m._FPDF_LoadPage(doc, 0)
        const tp = m._FPDFText_LoadPage(page)
        const n = m._FPDFText_CountChars(tp)
        const buf = m._malloc((n + 1) * 2)
        m._FPDFText_GetText(tp, 0, n, buf)
        const text = Buffer.from(m.HEAPU8.subarray(buf, buf + n * 2)).toString('utf16le')
        m._free(buf)
        m._FPDFText_ClosePage(tp)
        m._FPDF_ClosePage(page)
        return {
          revision: m._FPDF_GetSecurityHandlerRevision(doc),
          permissions: m._FPDF_GetDocPermissions(doc) >>> 0,
          userPermissions: m._FPDF_GetDocUserPermissions(doc) >>> 0,
          text: text.replace(/\s+/g, ' '),
        }
      },
      password,
    )
  } catch (err) {
    if (err instanceof PdfLoadError && err.code === 'password-required') return 'locked' as const
    throw err
  }
}
const limitsOf = (r: ReturnType<typeof read>) =>
  r === 'locked' ? r : [r.revision, r.permissions, r.userPermissions]

/** translate `source` (opened with `password`) from a fake stored translation */
async function translate(source: Uint8Array, password?: string, bilingual = false) {
  const pdfPath = join(dir, 'report.pdf')
  writeFileSync(pdfPath, source)
  const src = { pdfPath, ...(password !== undefined ? { password } : {}) }
  const tree = (await runStructureJob(
    { op: 'tree', source: src },
    deps(),
    () => {},
  )) as TreeJobValue
  const units = translationUnits(tree.tree)
  const keys = translationBlockKeys(units)
  const store = new ResultStore(userData)
  await store.writeTranslationMeta(tree.docHash, 'de', { provider: 'fake', model: 'm' })
  await store.writeTranslationBlocks(
    tree.docHash,
    'de',
    units.flatMap((u, i) => {
      const hit = Object.keys(DE).find((w) => runsText(u.runs).replace(/\s+/g, ' ').includes(w))
      return hit ? [{ key: keys[i]!, status: 'translated' as const, text: DE[hit]! }] : []
    }),
  )
  const outPath = join(dir, 'report.de.pdf')
  const value = (await runStructureJob(
    {
      op: 'writeBack',
      source: src,
      outPath,
      payload: { lang: 'de', ...(bilingual ? { bilingual: true } : {}) },
    },
    deps(),
    () => {},
  )) as WriteBackJobValue
  return { out: new Uint8Array(readFileSync(outPath)), value, outPath }
}

function filesUnder(path: string): string[] {
  return readdirSync(path).flatMap((name) => {
    const full = join(path, name)
    return statSync(full).isDirectory() ? filesUnder(full) : [full]
  })
}

beforeAll(async () => {
  m = (await loadPdfium()) as Security
  plain = await buildPdf([
    [
      { kind: 'text', text: HEADING, x: 72, y: 700, size: 22, bold: true },
      { kind: 'text', text: BODY, x: 72, y: 650 },
    ],
  ])
})
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pdf-protected-translation-'))
  userData = join(dir, 'user-data')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const CIPHERS = Object.keys(CIPHER_REVISIONS) as Cipher[]
/** how the file is protected, and the password the person typed (none for restrictions alone) */
const OPENINGS = [
  { how: 'the user password', user: USER, typed: USER },
  { how: 'the owner password', user: USER, typed: OWNER },
  { how: 'no password, restrictions alone', user: '', typed: undefined },
  { how: 'the owner password, restrictions alone', user: '', typed: OWNER },
]

describe.each(CIPHERS)('a translated PDF of a %s source', (cipher) => {
  it.each(OPENINGS)('opened with $how keeps passwords and limits', async ({ user, typed }) => {
    const source = await lockedPdf(plain, cipher, { user, owner: OWNER })
    expect(limitsOf(read(source, user))).toEqual([
      CIPHER_REVISIONS[cipher],
      expect.any(Number),
      expect.any(Number),
    ])
    const { out, value } = await translate(source, typed)

    for (const password of [undefined, user, OWNER, 'nope']) {
      expect(limitsOf(read(out, password))).toEqual(limitsOf(read(source, password)))
    }
    // a file that asks for a password still does, and the limits still bind the reader
    expect(read(out) === 'locked').toBe(user !== '')
    const asUser = read(out, user)
    const asOwner = read(out, OWNER)
    if (asUser === 'locked' || asOwner === 'locked') throw new Error('a password stopped working')
    expect(asUser.permissions & 0x18).toBe(0) // changing (bit 4) and copying (bit 5)
    expect(asUser.permissions).not.toBe(asOwner.permissions)
    for (const r of [asUser, asOwner]) {
      expect(r.text).toContain('Jahresbericht')
      expect(r.text).toContain('Flussufer')
      expect(r.text).not.toContain('quick brown fox')
    }
    expect(declaredProtection(out)!.entries).toEqual(declaredProtection(source)!.entries)
    expect((value.report as PdfTranslatedPdfReport).writer.translated).toBe(2)
  })

  it('the bilingual PDF is locked the same way', async () => {
    const source = await lockedPdf(plain, cipher, { user: USER, owner: OWNER })
    const { out } = await translate(source, USER, true)
    for (const password of [undefined, USER, OWNER]) {
      expect(limitsOf(read(out, password))).toEqual(limitsOf(read(source, password)))
    }
    const opened = read(out, OWNER)
    if (opened === 'locked') throw new Error('the owner password stopped working')
    expect(opened.text).toContain('quick brown fox')
    expect(opened.text).toContain('Flussufer')
  })
})

describe('sources from other writers', () => {
  it('object streams and a cross-reference stream', async () => {
    const source = await lockedPdf(
      plain,
      'aes-256',
      { user: USER, owner: OWNER },
      { file: ['--object-streams=generate'] },
    )
    expect(Buffer.from(source).toString('latin1')).toContain('/ObjStm')
    const { out } = await translate(source, USER)
    expect(limitsOf(read(out, OWNER))).toEqual(limitsOf(read(source, OWNER)))
    expect(read(out, USER)).toMatchObject({ text: expect.stringContaining('Flussufer') })
  })

  it('metadata left in the clear stays so', async () => {
    const doc = await PDFDocument.load(plain)
    const xmp = '<x:xmpmeta xmlns:x="adobe:ns:meta/">Open metadata</x:xmpmeta>'
    const stream = doc.context.stream(xmp, { Type: 'Metadata', Subtype: 'XML' })
    doc.catalog.set(PDFName.of('Metadata'), doc.context.register(stream))
    const source = await lockedPdf(
      await doc.save({ useObjectStreams: false }),
      'aes-256',
      { user: USER, owner: OWNER },
      { encrypt: ['--cleartext-metadata'] },
    )
    expect(Buffer.from(source).toString('latin1')).toContain('Open metadata')
    const { out } = await translate(source, USER)
    expect(declaredProtection(out)!.entries.encryptMetadata).toBe(false)
    expect(Buffer.from(out).toString('latin1')).toContain('Open metadata')
    expect(read(out, USER)).toMatchObject({ text: expect.stringContaining('Flussufer') })
  })

  it('an AES-256 revision 5 file', async () => {
    const source = pdfFixture('enc-r5-aes256.pdf')
    const password = 's3cret'
    const out = await rewriteKeepingProtection(m, source, password, async (pdf) => ({ pdf }))
    expect(limitsOf(read(out.pdf, password))).toEqual(limitsOf(read(source, password)))
    expect(read(out.pdf)).toBe('locked')
  })
})

describe('nothing unlocked is left behind', () => {
  it('the disk holds the source and the locked result alone, and no password', async () => {
    const source = await lockedPdf(plain, 'aes-128', { user: USER, owner: OWNER })
    const { outPath } = await translate(source, USER)
    const pdfs: string[] = []
    for (const file of filesUnder(dir)) {
      const text = readFileSync(file).toString('latin1')
      expect(text).not.toContain(USER)
      expect(text).not.toContain(OWNER)
      if (text.includes('%PDF')) pdfs.push(file)
    }
    expect(pdfs.sort()).toEqual([outPath, join(dir, 'report.pdf')].sort())
    expect(readFileSync(outPath).toString('latin1')).toContain('/Encrypt')
  })

  it('a wrong password writes nothing and is not repeated in the error', async () => {
    const source = await lockedPdf(plain, 'aes-256', { user: USER, owner: OWNER })
    const err = await rewriteKeepingProtection(m, source, 'typed-wrong', async (pdf) => ({
      pdf,
    })).catch((e: unknown) => e)
    expect(errorMessageOf(err).error).toBe('password-required')
    expect(errorMessageOf(err).message).not.toContain('typed-wrong')
  })
})

describe('a protection that cannot be put back', () => {
  const refuse = async (source: Uint8Array, password?: string) => {
    let written = 0
    const err = await rewriteKeepingProtection(m, source, password, async (pdf) => {
      written++
      return { pdf }
    }).catch((e: unknown) => e)
    return { err, written }
  }

  it('a file ID the lock cannot be derived from again is refused before the writer runs', async () => {
    const source = await lockedPdf(plain, 'rc4-128', { user: USER, owner: OWNER })
    // the same key material with a one-entry ID: it opens, but the ID cannot be written back
    const text = Buffer.from(source).toString('latin1')
    const id = /\/ID\s*\[\s*(<[0-9a-f]+>)\s*(<[0-9a-f]+>)\s*\]/i.exec(text)!
    const one = `/ID [${id[1]}]`.padEnd(id[0].length)
    const broken = new Uint8Array(Buffer.from(text.replace(id[0], one), 'latin1'))
    expect(read(broken, USER)).toMatchObject({ revision: 3 })
    const { err, written } = await refuse(broken, USER)
    expect(err).toBeInstanceOf(ProtectionNotKeptError)
    expect(errorMessageOf(err).error).toBe('protection-not-kept')
    expect(errorMessageOf(err).message).not.toContain(USER)
    expect(written).toBe(0)
  })

  it('a file both signed and AES-encrypted is refused: its signature value is not encrypted', async () => {
    const source = await lockedPdf(pdfFixture('signed-sample.pdf'), 'aes-128', {
      user: USER,
      owner: OWNER,
    })
    const { err, written } = await refuse(source, USER)
    expect(err).toBeInstanceOf(ProtectionNotKeptError)
    expect(written).toBe(0)
  })

  it('a certificate-encrypted file is refused', async () => {
    const source = new TextEncoder().encode(
      '%PDF-1.6\n1 0 obj\n<< /Filter /Adobe.PubSec /V 4 /Recipients [<00>] >>\nendobj\n' +
        'trailer\n<< /Encrypt 1 0 R >>\n%%EOF',
    )
    const { err, written } = await refuse(source)
    expect(err).toBeInstanceOf(Error)
    expect(written).toBe(0)
  })

  it('a result the lock cannot be put on is not handed out', async () => {
    const source = await lockedPdf(plain, 'aes-256', { user: USER, owner: OWNER })
    const err = await rewriteKeepingProtection(m, source, USER, async () => ({
      pdf: new Uint8Array([1, 2, 3]),
    })).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ProtectionNotKeptError)
  })
})

describe('an unprotected source', () => {
  it('reaches the writer as it is, and its result is not touched', async () => {
    const result = { pdf: new Uint8Array([9]), report: 'r' }
    let seen: Uint8Array | null = null
    const out = await rewriteKeepingProtection(m, plain, undefined, async (pdf) => {
      seen = pdf
      return result
    })
    expect(seen).toBe(plain)
    expect(out).toBe(result)
  })

  it('a signed one goes the same way as before', async () => {
    const signed = pdfFixture('signed-sample.pdf')
    const out = await rewriteKeepingProtection(m, signed, undefined, async (pdf) => ({ pdf }))
    expect(out.pdf).toBe(signed)
    expect((await PDFDocument.load(out.pdf)).getPageCount()).toBeGreaterThan(0)
  })
})
