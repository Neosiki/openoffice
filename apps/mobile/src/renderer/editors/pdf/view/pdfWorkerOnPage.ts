import { PDFWorker } from 'pdfjs-dist/legacy/build/pdf.mjs'

/**
 * Where a web view cannot start the worker, PDF.js imports the worker's file into the page and
 * takes `WorkerMessageHandler` from its exports. Vite drops the exports of a worker it bundles,
 * so the handler is taken from where the worker's code also leaves it: `globalThis.pdfjsWorker`.
 */
export function letWorkerRunOnPage(workerUrl: string): void {
  let handler: Promise<unknown> | undefined
  Object.defineProperty(PDFWorker, '_setupFakeWorkerGlobal', {
    configurable: true,
    get: () =>
      (handler ??= import(/* @vite-ignore */ workerUrl).then(
        () =>
          (globalThis as { pdfjsWorker?: { WorkerMessageHandler: unknown } }).pdfjsWorker
            ?.WorkerMessageHandler,
      )),
  })
}
