import { aiCreateRefusal } from '@genoffice/electron-utils/ai-create-guard'
import {
  WORK_LIMITS,
  type RequestedDocument,
  type WorkFormat,
} from '@genoffice/project-store/work-api'
import { isValidRenameName } from '../../rename-validation'
import { realPlainFileIn } from '../folder-files'
import type { ProjectAiVisibility } from '../project-guide'
import type { AskedDocument } from './records'

/**
 * What an AI asks for, checked. Every refusal goes back to it, so it is made of what it gave
 * and tells it what to do instead.
 */

export interface RequestDeps {
  /** Those there is a writer for */
  formats: ReadonlySet<WorkFormat>
  newId(): string
  platform: NodeJS.Platform
}

export type CheckedRequest =
  { status: 'ok'; documents: AskedDocument[] } | { status: 'invalid'; why: string }

const ALL_FORMATS: ReadonlySet<string> = new Set<WorkFormat>([
  'hwpx',
  'hwp',
  'docx',
  'xlsx',
  'pptx',
  'md',
])

class Refused extends Error {}
const refuse = (why: string): never => {
  throw new Refused(why)
}

const keyOf = (name: string) => name.normalize('NFC').toLowerCase()

/** What a model writes behind a name although it was told not to */
const EXTENSION = /\.(?:hwpx|hwp|docx|xlsx|pptx|md)$/i

/** The 255 bytes most file systems take, without the longest extension and a number behind the name */
const BASE_BYTES = 255 - '.hwpx'.length - ' (99)'.length

/** The file name without its extension: a name only, with what no file name may hold taken out */
function baseOf(given: string): string {
  const name = given.normalize('NFC').trim()
  if (/[\\/]/.test(name) || /^[a-z]:/i.test(name) || /^\.+$/.test(name)) {
    refuse(
      `"${given}" is not a file name. Give a name without a folder: documents are made at the top of the project folder.`,
    )
  }
  const base = name
    .replace(EXTENSION, '')
    // eslint-disable-next-line no-control-regex -- control characters are what no name may hold
    .replace(/[:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    // hidden files are hidden from the AI too, and Windows drops dots and spaces at the end
    .replace(/^[\s.]+|[\s.]+$/g, '')
  if (!base) refuse('Every document needs a name.')
  if (Array.from(base).length > WORK_LIMITS.nameChars) {
    refuse(
      `The name "${base.slice(0, 40)}..." is too long: at most ${WORK_LIMITS.nameChars} characters.`,
    )
  }
  if (Buffer.byteLength(base) > BASE_BYTES) {
    refuse(
      `The name "${base.slice(0, 40)}..." is too long: at most about ${Math.floor(BASE_BYTES / 3)} characters in Korean, Chinese or Japanese.`,
    )
  }
  if (!isValidRenameName(`${base}.md`)) refuse(`"${given}" cannot be the name of a file.`)
  return base
}

function formatOf({ name, format }: RequestedDocument, { formats }: RequestDeps): WorkFormat {
  if (!ALL_FORMATS.has(format) || !formats.has(format as WorkFormat)) {
    refuse(
      `The format "${format}" of "${name}" cannot be made. Give one of: ${[...formats].join(', ')}.`,
    )
  }
  const isOff = aiCreateRefusal(format)
  if (isOff) refuse(isOff)
  return format as WorkFormat
}

/** Folder-relative paths of files the AI may see, as they are on disk */
async function sourcesOf(
  { name, from = [] }: RequestedDocument,
  { root, isVisible }: ProjectAiVisibility,
  platform: NodeJS.Platform,
): Promise<string[]> {
  if (from.length > WORK_LIMITS.from) {
    refuse(`"${name}" names too many files in from: at most ${WORK_LIMITS.from}.`)
  }
  const paths: string[] = []
  for (const given of from) {
    const segments = given
      .trim()
      .replace(/\\/g, '/')
      .split('/')
      .filter((segment) => segment !== '' && segment !== '.')
    const isInside = segments.length > 0 && !segments.some((s) => s === '..' || s.includes(':'))
    const found =
      isInside && isVisible(segments.join('/'))
        ? await realPlainFileIn(root, segments, platform)
        : null
    // by the name on disk too: a short name may stand for a hidden or ignored file
    const path = found?.segments.join('/')
    if (path === undefined || !isVisible(path)) {
      refuse(
        `"${given}" in from of "${name}" is no file of the project you can see. Use a path of the file list; a document of this call belongs into after.`,
      )
    } else if (!paths.includes(path)) paths.push(path)
  }
  return paths
}

function assertNoCircle(documents: readonly AskedDocument[]): void {
  const done = new Set<string>()
  for (;;) {
    const next = documents.filter(
      ({ id, after }) => !done.has(id) && after.every((needed) => done.has(needed)),
    )
    for (const { id } of next) done.add(id)
    if (done.size === documents.length) return
    if (next.length === 0) {
      const left = documents.filter(({ id }) => !done.has(id)).map(({ name }) => `"${name}"`)
      refuse(`These documents wait for each other: ${left.join(', ')}. Change after.`)
    }
  }
}

async function documentsOf(
  given: readonly RequestedDocument[],
  visibility: ProjectAiVisibility,
  deps: RequestDeps,
): Promise<AskedDocument[]> {
  if (given.length === 0) refuse('Name at least one document.')
  if (given.length > WORK_LIMITS.documents) {
    refuse(`At most ${WORK_LIMITS.documents} documents can be asked for at once.`)
  }
  const ids = new Map<string, string>()
  const named = given.map((document) => {
    const format = formatOf(document, deps)
    const base = baseOf(document.name)
    const name = `${base}.${format}`
    if (ids.has(keyOf(name)))
      refuse(`"${name}" was asked for twice. Give each document its own name.`)
    const id = deps.newId()
    ids.set(keyOf(name), id)
    return { document, id, name, base, format }
  })
  // a name without its extension is enough where only one document has it
  const byBase = new Map<string, string[]>()
  for (const { base, id } of named) {
    byBase.set(keyOf(base), [...(byBase.get(keyOf(base)) ?? []), id])
  }
  const needed = (wanted: string, by: string): string => {
    const bases =
      byBase.get(keyOf(wanted)) ?? byBase.get(keyOf(wanted.replace(EXTENSION, ''))) ?? []
    const id = ids.get(keyOf(wanted)) ?? (bases.length === 1 ? bases[0] : undefined)
    return id ?? refuse(`"${wanted}" in after of "${by}" is no document of this call.`)
  }
  const documents: AskedDocument[] = []
  for (const { document, id, name, format } of named) {
    const what = document.what.trim()
    if (!what) refuse(`Say in what what to write in "${name}".`)
    if (what.length > WORK_LIMITS.whatChars) {
      refuse(`what of "${name}" is too long: at most ${WORK_LIMITS.whatChars} characters.`)
    }
    documents.push({
      ...{ id, name, format, what },
      from: await sourcesOf(document, visibility, deps.platform),
      after: [...new Set((document.after ?? []).map((wanted) => needed(wanted.trim(), name)))],
    })
  }
  assertNoCircle(documents)
  return documents
}

export async function checkRequest(
  given: readonly RequestedDocument[],
  visibility: ProjectAiVisibility,
  deps: RequestDeps,
): Promise<CheckedRequest> {
  try {
    return { status: 'ok', documents: await documentsOf(given, visibility, deps) }
  } catch (error) {
    if (error instanceof Refused) return { status: 'invalid', why: error.message }
    throw error
  }
}
