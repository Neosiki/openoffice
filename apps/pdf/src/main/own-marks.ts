/**
 * A copy without the person's marks is also one without their voice and bookmarks: neither is an
 * annotation, so removing those leaves them behind (a lecture's recording in a handed-in sheet).
 */
import { PDFDocument } from 'pdf-lib'
import { applyBookmarkEdits, readBookmarks } from './bookmarks'
import { applyRecordingEdits, readRecordings } from './recordings'

/** The same bytes when the document has neither */
export async function withoutRecordingsAndBookmarks(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const recordings = readRecordings(doc).map((r) => r.id)
  const bookmarks = readBookmarks(doc)
  if (recordings.length === 0 && bookmarks.length === 0) return bytes
  applyRecordingEdits(doc, { remove: recordings })
  applyBookmarkEdits(doc, { remove: bookmarks }, new Set())
  return doc.save({ useObjectStreams: false, updateFieldAppearances: false })
}
