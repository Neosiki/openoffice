/**
 * Writes a PDF piece by piece while its pages are made, so a long document
 * never stands in memory whole (decision 0271).
 *
 * pdf-lib builds the objects. After each page `flush` hands the finished
 * streams (the page's picture, its text) to `write` and forgets them; what
 * stays is the page tree, about a kilobyte a page. Objects may come in any
 * order in a PDF, the table at the end says where each one starts.
 */
import { PDFDocument, PDFStream, type PDFObject, type PDFRef } from 'pdf-lib'

const ascii = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0))

export class PdfFileWriter {
  /** Byte offset of each object written, by its number. */
  private readonly offsets = new Map<number, number>()
  private size = 0

  private constructor(
    /** Add pages here; finish with a page before the next `flush`. */
    readonly pdf: PDFDocument,
    private readonly write: (bytes: Uint8Array) => Promise<void>,
  ) {}

  static async create(write: (bytes: Uint8Array) => Promise<void>): Promise<PdfFileWriter> {
    const writer = new PdfFileWriter(await PDFDocument.create(), write)
    // The second line tells programs that move files that this one is binary.
    await writer.put(ascii('%PDF-1.7\n%\u00e2\u00e3\u00cf\u00d3\n'))
    return writer
  }

  /** Writes the streams made so far and lets go of them. */
  async flush(): Promise<void> {
    await this.pdf.flush()
    await this.writeStreams()
  }

  /**
   * `flush` without the fonts: a font cut down to the characters used is only complete after the
   * last page, and flushing would write it anew every time. Pictures have to be embedded
   * (`PDFImage.embed`) by whoever adds them.
   */
  async writeStreams(): Promise<void> {
    const { context } = this.pdf
    for (const [ref, object] of context.enumerateIndirectObjects()) {
      if (!(object instanceof PDFStream)) continue
      await this.putObject(ref, object)
      context.delete(ref)
    }
  }

  /** Writes what is left and closes the file. Nothing can be added after this. */
  async finish(): Promise<void> {
    await this.flush()
    const { context } = this.pdf
    for (const [ref, object] of context.enumerateIndirectObjects()) {
      await this.putObject(ref, object)
    }
    const count = context.largestObjectNumber + 1
    const table = ['xref', `0 ${count}`, '0000000000 65535 f ']
    for (let number = 1; number < count; number += 1) {
      const offset = this.offsets.get(number)
      table.push(
        offset === undefined
          ? '0000000000 65535 f '
          : `${String(offset).padStart(10, '0')} 00000 n `,
      )
    }
    const { Root, Info } = context.trailerInfo
    const trailer = `trailer\n<< /Size ${count} /Root ${String(Root)}${Info ? ` /Info ${String(Info)}` : ''} >>`
    const start = this.size
    await this.put(ascii(`${table.join('\n')}\n${trailer}\nstartxref\n${start}\n%%EOF\n`))
  }

  private async putObject(ref: PDFRef, object: PDFObject): Promise<void> {
    this.offsets.set(ref.objectNumber, this.size)
    const head = ascii(`${ref.objectNumber} ${ref.generationNumber} obj\n`)
    const tail = ascii('\nendobj\n')
    const bytes = new Uint8Array(head.length + object.sizeInBytes() + tail.length)
    bytes.set(head, 0)
    const end = head.length + object.copyBytesInto(bytes, head.length)
    bytes.set(tail, end)
    await this.put(bytes.subarray(0, end + tail.length))
  }

  private async put(bytes: Uint8Array): Promise<void> {
    this.size += bytes.length
    await this.write(bytes)
  }
}
