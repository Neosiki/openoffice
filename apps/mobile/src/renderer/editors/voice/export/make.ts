/** The files that a note can become, beside the note itself. */
import {
  noteToMarkdown,
  noteToSrt,
  noteToTextFile,
  type ExportChoice,
  type ExportLabels,
  type VoiceNote,
} from '@genoffice/voice-note'

export type DocumentKind = 'hwp' | 'docx' | 'md' | 'txt' | 'srt'

const EXTENSIONS: Record<DocumentKind, string> = {
  hwp: '.hwpx',
  docx: '.docx',
  md: '.md',
  txt: '.txt',
  srt: '.srt',
}

/** The title may come from an AI: no folders, and nothing that a file name cannot hold. */
export function fileNameOf(title: string, kind: DocumentKind): string {
  // eslint-disable-next-line no-control-regex -- they are what must not be in it
  const name = title.replace(/[\s\\/:*?"<>|\u0000-\u001f]+/g, ' ')
  const short = [...name.replace(/^[. ]+/, '')].slice(0, 80).join('')
  return `${short.replace(/[. ]+$/, '') || 'Voice note'}${EXTENSIONS[kind]}`
}

/** The bytes of a document that says what `markdown` says. */
export async function documentBytes(
  kind: Exclude<DocumentKind, 'srt' | 'txt'>,
  markdown: string,
): Promise<Uint8Array> {
  if (kind === 'md') return new TextEncoder().encode(markdown)
  const { markdownToDocx, markdownToHwpx } = await import('../../markdownToHwp')
  return kind === 'docx' ? markdownToDocx(markdown) : (await markdownToHwpx(markdown)).bytes
}

export const noteBytes = async (
  kind: DocumentKind,
  note: VoiceNote,
  labels: ExportLabels,
  choice: ExportChoice,
): Promise<Uint8Array> => {
  if (kind === 'srt') return new TextEncoder().encode(noteToSrt(note, labels, choice))
  if (kind === 'txt') return new TextEncoder().encode(noteToTextFile(note, labels, choice))
  return documentBytes(kind, noteToMarkdown(note, labels, choice))
}
