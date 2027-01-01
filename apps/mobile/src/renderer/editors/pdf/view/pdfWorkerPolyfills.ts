// Runs before PDF.js's worker code (pdfWorkerEntry.ts imports it first).
import { fillTransferToFixedLength } from './arrayBufferTransfer'

fillTransferToFixedLength()
