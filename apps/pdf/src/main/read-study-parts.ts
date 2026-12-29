/**
 * What a document keeps besides its annotations: the person's bookmarks and recordings, and the
 * image of a picture they put on a page. Reading only; the phone asks for these when they are
 * needed, as each question parses the whole file.
 */
import { readBookmarks, type SavedBookmark } from './bookmarks'
import { readPictureImage, type PictureImage } from './picture-annot'
import { openForReading, type ReadEditableAnnotsOptions } from './read-editable-annots'
import { readRecordings, readRecordingSound, type SavedRecording } from './recordings'

export interface SavedStudyParts {
  bookmarks: SavedBookmark[]
  recordings: SavedRecording[]
}

/** Nothing for a file that cannot be read (as readEditableAnnots) */
export async function readStudyParts(
  bytes: Uint8Array,
  options: ReadEditableAnnotsOptions = {},
): Promise<SavedStudyParts> {
  const doc = await openForReading(bytes, options)
  return doc
    ? { bookmarks: readBookmarks(doc), recordings: readRecordings(doc) }
    : { bookmarks: [], recordings: [] }
}

/** The sound file of a recording; null when the document has none of this id */
export async function readSoundOf(
  bytes: Uint8Array,
  id: string,
  options: ReadEditableAnnotsOptions = {},
): Promise<Uint8Array | null> {
  const doc = await openForReading(bytes, options)
  return doc && readRecordingSound(doc, id)
}

/** The image of a picture on a page (readPictureAnnots gives its object number); null: not known */
export async function readPictureOf(
  bytes: Uint8Array,
  pageIndex: number,
  objNum: number,
  options: ReadEditableAnnotsOptions = {},
): Promise<PictureImage | null> {
  const doc = await openForReading(bytes, options)
  return doc && readPictureImage(doc, pageIndex, objNum)
}
