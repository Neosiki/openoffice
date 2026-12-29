/**
 * One text flow for each open document, shared by the text without the pages and reading aloud,
 * with the scanned pages that were read on the device in their place. It ends with its last user.
 */
import { getPdfEngine } from '../engine'
import { ocrPagesOf } from '../ocr/ocrPages'
import type { PdfOpenedDocument } from '../view/model'
import { recognizedFlowPage } from './recognized'
import { createTextFlow, type TextFlow } from './textFlow'
import type { FlowPage } from './types'

export interface DocumentFlow extends Omit<TextFlow, 'dispose'> {
  /** Lets go of it. */
  release(): void
}

interface Shared {
  readonly flow: TextFlow
  users: number
}

const open = new WeakMap<PdfOpenedDocument, Shared>()

/** The recognized page as text, made once: the screen compares pages by identity. */
const read = new WeakMap<object, FlowPage>()

function recognized(model: PdfOpenedDocument, index: number): FlowPage | null {
  const data = ocrPagesOf(model).get(index)?.data
  if (!data) return null
  let page = read.get(data)
  if (!page) {
    page = recognizedFlowPage(index, data)
    read.set(data, page)
  }
  return page
}

export function openDocumentFlow(model: PdfOpenedDocument): DocumentFlow {
  let shared = open.get(model)
  if (!shared) {
    shared = { flow: createTextFlow(getPdfEngine(), model), users: 0 }
    open.set(model, shared)
  }
  const { flow } = shared
  const mine = shared
  mine.users += 1
  let held = true
  return {
    // asked of the reader too: it stays by the page on the screen
    async page(index) {
      return recognized(model, index) ?? flow.page(index)
    },
    peek: (index) => recognized(model, index) ?? flow.peek(index),
    release() {
      if (!held) return
      held = false
      mine.users -= 1
      if (mine.users > 0) return
      open.delete(model)
      flow.dispose()
    },
  }
}
