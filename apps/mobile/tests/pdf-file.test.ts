// @vitest-environment node
// A PDF written while its pages are made: the same document as one built whole, and what is
// kept in memory does not grow with the pictures.
import { PDFDocument, PDFStream } from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import { PdfFileWriter } from '../src/renderer/editors/shared/pdfFile'
import { openRasterPdfFile } from '../src/renderer/editors/shared/pdfExport'

// One gray pixel.
const JPEG = Uint8Array.from(
  atob(
    '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=',
  ),
  (char) => char.charCodeAt(0),
)

const pageOf = (index: number) => ({
  bytes: JPEG,
  mime: 'image/jpeg' as const,
  widthPt: 500 + index,
  heightPt: 800,
  text: [
    {
      x: 20,
      y: 40,
      ux: 1,
      uy: 0,
      size: 20,
      chars: [...`쪽${index}`].map((text, at) => ({ text, at: at * 20, advance: 20 })),
    },
  ],
})

async function written(count: number) {
  const pieces: Uint8Array[] = []
  const file = await openRasterPdfFile(async (bytes) => void pieces.push(bytes.slice()))
  for (let index = 0; index < count; index += 1) await file.addPage(pageOf(index))
  await file.finish()
  return new Uint8Array(await new Blob(pieces as BlobPart[]).arrayBuffer())
}

describe('a PDF written piece by piece', () => {
  it('opens with every page, its picture and its text', async () => {
    const pdf = await PDFDocument.load(await written(5), { throwOnInvalidObject: true })
    expect(pdf.getPages().map((page) => page.getWidth())).toEqual([500, 501, 502, 503, 504])
    for (const page of pdf.getPages()) {
      const resources = page.node.Resources()!
      expect(resources.toString()).toContain('/XObject')
      expect(resources.toString()).toContain('/IeumTextLayer')
    }
  })

  it('points at every object where it starts', async () => {
    const bytes = await written(3)
    const text = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('')
    const start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)![1])
    const table = text.slice(start)
    expect(table.startsWith('xref\n0 ')).toBe(true)
    const entries = [...table.matchAll(/^(\d{10}) (\d{5}) ([nf]) $/gm)]
    expect(entries).toHaveLength(Number(/\/Size (\d+)/.exec(table)![1]))
    entries.forEach(([, offset, , kind], number) => {
      if (kind === 'n') expect(text.slice(Number(offset))).toMatch(new RegExp(`^${number} 0 obj\n`))
    })
    expect(entries.filter(([, , , kind]) => kind === 'n').length).toBeGreaterThan(9)
  })

  it('lets go of each page once it is written', async () => {
    const writer = await PdfFileWriter.create(async () => {})
    for (let index = 0; index < 30; index += 1) {
      const page = writer.pdf.addPage()
      page.drawImage(await writer.pdf.embedJpg(JPEG), { x: 0, y: 0, width: 10, height: 10 })
      await writer.flush()
      const kept = writer.pdf.context.enumerateIndirectObjects().map(([, object]) => object)
      expect(kept.some((object) => object instanceof PDFStream)).toBe(false)
    }
  })

  it('stops when the device refuses a piece', async () => {
    let room = 3000
    const file = await openRasterPdfFile(async (bytes) => {
      room -= bytes.length
      if (room < 0) throw new Error('full')
    })
    await expect(
      (async () => {
        for (let index = 0; index < 100; index += 1) await file.addPage(pageOf(index))
      })(),
    ).rejects.toThrow('full')
  })
})
