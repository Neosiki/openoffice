/** PDFs whose page list names pages that are not in the file (built in memory). */
import { PDFDocument, PDFName, PDFString, StandardFonts, type PDFPage } from 'pdf-lib'

export interface LostPagePdf {
  /** one text per page */
  pages: string[]
  /** 1-based pages whose object is taken out of the file */
  lost: number[]
  /** a line on page `from` that leads to page `to` (1-based), named by its object or by its number */
  links?: { from: number; to: number; text: string; byNumber?: boolean }[]
}

export async function lostPagePdf(o: LostPagePdf): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false })
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const made: PDFPage[] = o.pages.map((text) => {
    const page = doc.addPage([612, 792])
    if (text) page.drawText(text, { x: 72, y: 720, size: 14, font })
    return page
  })
  for (const page of made) page.node.set(PDFName.of('Annots'), doc.context.obj([]))
  o.links?.forEach(({ from, to, text, byNumber }, i) => {
    const page = made[from - 1]!
    const y = 640 - i * 40
    page.drawText(text, { x: 72, y, size: 12, font })
    const annot = doc.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [72, y - 3, 72 + font.widthOfTextAtSize(text, 12), y + 12],
      Border: [0, 0, 0],
      Contents: PDFString.of(text),
      Dest: [byNumber ? to - 1 : made[to - 1]!.ref, 'XYZ', null, null, null],
    })
    page.node.addAnnot(doc.context.register(annot))
  })
  await doc.flush()
  // the page list still names them, and still counts them
  for (const n of o.lost) doc.context.delete(made[n - 1]!.ref)
  return doc.save({ useObjectStreams: false, addDefaultPage: false })
}
