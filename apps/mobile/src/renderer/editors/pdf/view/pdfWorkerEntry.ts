// The PDF.js worker of the app: what an old web view lacks is filled in first, then PDF.js's own
// worker runs. The app's polyfills.ts does not reach here, a worker has globals of its own.
import './pdfWorkerPolyfills'
import 'pdfjs-dist/legacy/build/pdf.worker.min.mjs'
