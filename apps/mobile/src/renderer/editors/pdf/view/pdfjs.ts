// PDF.js for the mobile PDF editor: the legacy build (as the PC editor uses) with its
// worker served from the app bundle, after what old web views lack (pdfWorkerEntry.ts). The
// CMaps, standard fonts and wasm decoders sit at `pdfjs/` next to the page (vite.config.ts
// copies them), the path PC view-config.ts reads.
import { GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from './pdfWorkerEntry?worker&url'
import { letWorkerRunOnPage } from './pdfWorkerOnPage'

// Under Node (the test runner) PDF.js has already chosen its in-process worker; keep it.
if (!GlobalWorkerOptions.workerSrc) {
  GlobalWorkerOptions.workerSrc = workerUrl
  letWorkerRunOnPage(workerUrl)
}

export {
  AnnotationMode,
  PDFDataRangeTransport,
  TextLayer,
  getDocument,
} from 'pdfjs-dist/legacy/build/pdf.mjs'
