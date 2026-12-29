/**
 * The text flow inside the engine worker: documents kept open by the caller's
 * number, each answering one page at a time.
 */
import type { PdfiumModule } from '../../../../../../../../packages/pdf2docx/src/extract/pdfium'
import type { FlowPage } from '../types'
import { FlowDocument } from './document'
import { FlowClosedError } from './errors'

const documents = new Map<number, FlowDocument>()

/** Opens `bytes` under `id`, in the place of what was open under it */
export function openFlow(
  m: PdfiumModule,
  id: number,
  bytes: Uint8Array,
  password: string | undefined,
): { pageCount: number } {
  closeFlow(id)
  const document = FlowDocument.open(m, bytes, password)
  documents.set(id, document)
  return { pageCount: document.pageCount }
}

export function readFlowPage(id: number, pageIndex: number): FlowPage {
  const document = documents.get(id)
  if (!document) throw new FlowClosedError()
  return document.page(pageIndex)
}

export function closeFlow(id: number): void {
  documents.get(id)?.close()
  documents.delete(id)
}
