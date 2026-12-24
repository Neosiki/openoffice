/** What goes into each kind of file that is made of a note. */
import {
  noteToMarkdown,
  noteToSrt,
  noteToTextFile,
  type ExportChoice,
  type ExportLabels,
  type VoiceNote,
} from '@genoffice/voice-note'
import type { DocumentKind } from '../../shared/ipc'
import { markdownToWord } from './word'

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text)

/** The bytes of a document that says what `markdown` says. An HWP document begins as a Word one. */
export const documentBytes = (
  kind: Exclude<DocumentKind, 'srt' | 'txt'>,
  markdown: string,
): Promise<Uint8Array> =>
  kind === 'md' ? Promise.resolve(utf8(markdown)) : markdownToWord(markdown)

export const noteBytes = (
  kind: DocumentKind,
  note: VoiceNote,
  labels: ExportLabels,
  choice: ExportChoice,
): Promise<Uint8Array> => {
  if (kind === 'srt') return Promise.resolve(utf8(noteToSrt(note, labels, choice)))
  if (kind === 'txt') return Promise.resolve(utf8(noteToTextFile(note, labels, choice)))
  return documentBytes(kind, noteToMarkdown(note, labels, choice))
}
