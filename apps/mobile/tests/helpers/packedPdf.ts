// A file as a tool leaves it that compresses PDFs: the objects packed into object streams, where the
// names of this app are not in sight any more.
import { PDFDocument } from 'pdf-lib'
import { expect } from 'vitest'
import { holdsText } from '../../src/renderer/editors/pdf/edit/studyParts'

export async function packed(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const out = await doc.save({ useObjectStreams: true })
  expect(holdsText(out, '/ObjStm')).toBe(true)
  expect(holdsText(out, '/GenOffice')).toBe(false)
  return out
}
