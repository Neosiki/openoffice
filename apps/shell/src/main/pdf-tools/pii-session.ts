/**
 * The PII review session the PDF tools window owns one of per window (spec C7).
 *
 * It keeps what the renderer may never see — each candidate's original value,
 * character offsets and rectangles — and the marker table that ties one value to
 * one marker across every file. Everything handed out here is a row for the review
 * table: no path, no rectangle, no page text, no original value.
 *
 * Electron-free and file-free on purpose: the window wires it to the job process and
 * the document bytes, and a test can drive it without either. The table lives in
 * memory only; nothing in this module touches a disk.
 */
import { randomUUID } from 'node:crypto'
import { PseudonymVault } from '@genoffice/agent-core/pseudonym-vault'
import { shownValue } from '../../../../pdf/src/main/pii-mask'
import type { PiiCandidate, PiiMappingEntry, PiiPageNote } from '../../../../pdf/src/main/pii-mask'
import type {
  PdfPiiCandidateRow,
  PdfPiiFileRow,
  PdfPiiKind,
  PdfPiiSettings,
  PdfPiiState,
} from '../../shared/pdf-tools-api'

/** Kinds the review table offers by default; `classNo` stays off until asked for. */
const DEFAULT_KINDS: readonly PdfPiiKind[] = [
  'rrn',
  'phone',
  'email',
  'card',
  'account',
  'bizno',
  'name',
  'address',
  'other_id',
  'custom',
]

/** A found candidate plus the review state only this process knows. */
interface Row extends PiiCandidate {
  picked: boolean
  /** the person drew this rectangle by hand */
  direct?: boolean
}

interface FileRecord {
  fileId: string
  inputId: string
  name: string
  pageCount: number
  status: 'found' | 'rejected' | 'failed'
  reason?: PdfPiiFileRow['reason']
  candidates: Row[]
  noTextPages: number[]
}

/** What the window needs to call back into the session for one input id. */
export interface PiiFileInfo {
  fileId: string
  inputId: string
  name: string
  pageCount: number
  status: 'found' | 'rejected' | 'failed'
  reason?: PdfPiiFileRow['reason']
}

export interface PiiFoundInput {
  pageCount: number
  candidates: readonly PiiCandidate[]
  pageNotes: readonly PiiPageNote[]
}

export interface PiiRegionInput {
  /** 0-based page index inside the file */
  pageIndex: number
  start: number
  end: number
  /** the page text the drawn rectangle covers, already trimmed */
  value: string
}

export type PiiAddRegionResult =
  { ok: true; id: string } | { ok: false; reason: 'not-found' | 'range' | 'no-text' }

export type PiiUnmaskResult = { ok: true; text: string; unknown: number } | { ok: false }

const defaultSettings = (): PdfPiiSettings => ({
  kinds: [...DEFAULT_KINDS],
  strict: false,
  names: [],
  classNo: false,
})

/** One file's kept candidates, stripped of the review-only fields `maskPii` does not read. */
function toCandidate(row: Row): PiiCandidate {
  return {
    id: row.id,
    fileId: row.fileId,
    kind: row.kind,
    pageIndex: row.pageIndex,
    start: row.start,
    end: row.end,
    value: row.value,
    rects: row.rects,
    context: row.context,
    weak: row.weak,
    occurrences: row.occurrences,
  }
}

export class PiiSession {
  /** Names the session in every candidate id, so an id cannot be guessed. */
  readonly id: string
  private currentVault = new PseudonymVault()
  private files: FileRecord[] = []
  private readonly ids = new Map<string, { row: Row; file: FileRecord }>()
  private counter = 0
  private settingsValue = defaultSettings()
  private readonly mapping = new Map<string, string>()
  /** opaque per-value ids, so the renderer can say "this value everywhere" without the value */
  private readonly groups = new Map<string, string>()
  private groupSeq = 0

  constructor(options: { id?: string } = {}) {
    this.id = options.id ?? randomUUID()
  }

  /** The one vault this session's files share: a value keeps its marker everywhere. */
  get vault(): PseudonymVault {
    return this.currentVault
  }

  get settings(): PdfPiiSettings {
    return {
      kinds: [...this.settingsValue.kinds],
      strict: this.settingsValue.strict,
      names: [...this.settingsValue.names],
      classNo: this.settingsValue.classNo,
    }
  }

  /** The roster and the chosen kinds; they survive more files and only `clear()` drops them. */
  setSettings(next: PdfPiiSettings): void {
    const names = next.names.map((name) => name.trim()).filter((name) => name !== '')
    this.settingsValue = {
      kinds: [...next.kinds],
      strict: next.strict === true,
      names: [...new Set(names)],
      classNo: next.classNo === true,
    }
  }

  /** Add a picked input once; the same input id keeps its file and its candidates. */
  addFile(file: { inputId: string; name: string }, fileId?: string): string {
    const known = this.fileForInput(file.inputId)
    if (known) return known.fileId
    const id = fileId ?? randomUUID()
    this.files.push({
      fileId: id,
      inputId: file.inputId,
      name: file.name,
      pageCount: 0,
      status: 'found',
      candidates: [],
      noTextPages: [],
    })
    return id
  }

  fileIdForInput(inputId: string): string | null {
    return this.fileForInput(inputId)?.fileId ?? null
  }

  fileInfo(fileId: string): PiiFileInfo | null {
    const file = this.fileById(fileId)
    if (!file) return null
    return {
      fileId: file.fileId,
      inputId: file.inputId,
      name: file.name,
      pageCount: file.pageCount,
      status: file.status,
      ...(file.reason ? { reason: file.reason } : {}),
    }
  }

  /** Replace what a find reported for one file: re-finding drops the old picks. */
  setFound(fileId: string, found: PiiFoundInput): boolean {
    const file = this.fileById(fileId)
    if (!file) return false
    this.forget(file)
    file.pageCount = Number.isInteger(found.pageCount) ? found.pageCount : 0
    file.status = 'found'
    delete file.reason
    file.noTextPages = found.pageNotes.map((note) => note.pageIndex)
    file.candidates = found.candidates.map((candidate) => {
      const row: Row = {
        id: this.nextId(fileId),
        fileId,
        kind: candidate.kind,
        pageIndex: candidate.pageIndex,
        start: candidate.start,
        end: candidate.end,
        value: candidate.value,
        rects: candidate.rects,
        context: candidate.context,
        weak: candidate.weak,
        occurrences: candidate.occurrences,
        picked: true,
      }
      this.ids.set(row.id, { row, file })
      return row
    })
    return true
  }

  /** The file cannot be searched at all (a form, or a lock that was not lifted). */
  setRefused(fileId: string, reason: 'form' | 'encrypted'): boolean {
    const file = this.fileById(fileId)
    if (!file) return false
    this.forget(file)
    file.status = 'rejected'
    file.reason = reason
    file.candidates = []
    file.noTextPages = []
    return true
  }

  /** The file was searched and could not be read: no candidates, and it says why. */
  setFailed(fileId: string, reason: 'unreadable' | 'failed' = 'failed'): boolean {
    const file = this.fileById(fileId)
    if (!file) return false
    this.forget(file)
    file.status = 'failed'
    file.reason = reason
    file.candidates = []
    file.noTextPages = []
    return true
  }

  /** The review table's whole view: rows only, never a path, rectangle, offset or value. */
  state(): PdfPiiState {
    return {
      sessionId: this.id,
      settings: this.settings,
      files: this.files.map((file) => ({
        fileId: file.fileId,
        inputId: file.inputId,
        name: file.name,
        pageCount: file.pageCount,
        status: file.status,
        ...(file.reason ? { reason: file.reason } : {}),
        candidates: file.candidates.map((row) => this.rowFor(row)),
        noTextPages: [...file.noTextPages],
      })),
    }
  }

  /** The original value of exactly the rows asked for; unknown or foreign ids refuse all. */
  reveal(
    ids: readonly string[],
  ): { ok: true; values: { id: string; value: string }[] } | { ok: false } {
    const values: { id: string; value: string }[] = []
    for (const id of ids) {
      const hit = this.ids.get(id)
      if (!hit) return { ok: false }
      values.push({ id, value: hit.row.value })
    }
    return { ok: true, values }
  }

  /**
   * Apply the renderer's checked rows. Only files named by input id may change;
   * any id outside them refuses the whole call and leaves every check as it was.
   */
  setPicked(ids: readonly string[], inputIds: readonly string[]): boolean {
    const allowed = new Set<FileRecord>()
    for (const inputId of inputIds) {
      const file = this.fileForInput(inputId)
      if (file) allowed.add(file)
    }
    const picked = new Set<string>()
    for (const id of ids) {
      const hit = this.ids.get(id)
      if (!hit || !allowed.has(hit.file)) return false
      picked.add(id)
    }
    for (const file of allowed) {
      for (const row of file.candidates) row.picked = picked.has(row.id)
    }
    return true
  }

  /** The kept candidates of these files, as `maskPii` takes them. */
  candidatesForPicked(inputIds: readonly string[]): PiiCandidate[] {
    return this.filesFor(inputIds).flatMap((file) =>
      file.candidates.filter((row) => row.picked).map(toCandidate),
    )
  }

  /** Kept rows with their review state; the window uses this to count a file. */
  pickedFor(inputIds: readonly string[]): PiiCandidate[] {
    return this.candidatesForPicked(inputIds)
  }

  /** The deduplicated values of kept rows only: a cleared row is not in this list. */
  valuesForPicked(inputIds: readonly string[]): string[] {
    const seen = new Set<string>()
    const values: string[] = []
    for (const candidate of this.candidatesForPicked(inputIds)) {
      if (seen.has(candidate.value)) continue
      seen.add(candidate.value)
      values.push(candidate.value)
    }
    return values
  }

  /**
   * The rows of one file that hold any of these values (optionally on one 1-based
   * page), so a failure can point at them in the table without naming the value.
   */
  idsForValues(inputId: string, values: readonly string[], page?: number): string[] {
    const file = this.fileForInput(inputId)
    if (!file || values.length === 0) return []
    const wanted = new Set(values)
    return file.candidates
      .filter((row) => wanted.has(row.value) && (page === undefined || row.pageIndex + 1 === page))
      .map((row) => row.id)
  }

  /** A rectangle the person drew: one direct `custom` candidate, kept at once. */
  addRegion(fileId: string, region: PiiRegionInput): PiiAddRegionResult {
    const file = this.fileById(fileId)
    if (!file) return { ok: false, reason: 'not-found' }
    if (
      !Number.isInteger(region.pageIndex) ||
      region.pageIndex < 0 ||
      region.pageIndex >= file.pageCount
    ) {
      return { ok: false, reason: 'range' }
    }
    if (
      !Number.isInteger(region.start) ||
      !Number.isInteger(region.end) ||
      region.start < 0 ||
      region.end <= region.start
    ) {
      return { ok: false, reason: 'no-text' }
    }
    const value = region.value.trim()
    if (value === '') return { ok: false, reason: 'no-text' }
    const row: Row = {
      id: this.nextId(fileId),
      fileId,
      kind: 'custom',
      pageIndex: region.pageIndex,
      start: region.start,
      end: region.end,
      value,
      rects: [],
      context: '',
      weak: false,
      occurrences: 1,
      picked: true,
      direct: true,
    }
    file.candidates.push(row)
    this.ids.set(row.id, { row, file })
    return { ok: true, id: row.id }
  }

  /** Add the markers a mask run registered, first registration order kept. */
  noteMapping(entries: readonly PiiMappingEntry[]): void {
    for (const entry of entries) {
      if (!this.mapping.has(entry.marker)) this.mapping.set(entry.marker, entry.value)
    }
  }

  mappingEntries(): PiiMappingEntry[] {
    return [...this.mapping].map(([marker, value]) => ({ marker, value }))
  }

  /** Put real values back from the table; tokens the table does not know are counted. */
  unmask(text: string): PiiUnmaskResult {
    if (this.mapping.size === 0) return { ok: false }
    let unknown = 0
    const out = text.replace(/\{\{[^{}]*\}\}/g, (token) => {
      const value = this.mapping.get(token)
      if (value === undefined) {
        unknown++
        return token
      }
      return value
    })
    return { ok: true, text: out, unknown }
  }

  /** [새 작업]: no files, no picks, no table, a fresh vault and default settings. */
  clear(): void {
    this.files = []
    this.ids.clear()
    this.counter = 0
    this.mapping.clear()
    this.groups.clear()
    this.groupSeq = 0
    this.currentVault = new PseudonymVault()
    this.settingsValue = defaultSettings()
  }

  private rowFor(row: Row): PdfPiiCandidateRow {
    return {
      id: row.id,
      fileId: row.fileId,
      kind: row.kind,
      page: row.pageIndex + 1,
      shown: shownValue(row.kind, row.value),
      context: row.context,
      weak: row.weak,
      occurrences: row.occurrences,
      group: this.groupFor(row.kind, row.value),
      picked: row.picked,
      ...(row.direct ? { direct: true } : {}),
    }
  }

  /** One opaque id per distinct value, the same in every file; never the value itself. */
  private groupFor(kind: PdfPiiKind, value: string): string {
    const key = `${kind}\u0000${value.trim()}`
    const known = this.groups.get(key)
    if (known) return known
    this.groupSeq++
    const group = `g${this.groupSeq}`
    this.groups.set(key, group)
    return group
  }

  private nextId(fileId: string): string {
    this.counter++
    return `pii:${this.id}:${fileId}:${this.counter}`
  }

  private forget(file: FileRecord): void {
    for (const row of file.candidates) this.ids.delete(row.id)
  }

  private fileById(fileId: string): FileRecord | undefined {
    return this.files.find((file) => file.fileId === fileId)
  }

  private fileForInput(inputId: string): FileRecord | undefined {
    return this.files.find((file) => file.inputId === inputId)
  }

  private filesFor(inputIds: readonly string[]): FileRecord[] {
    const out: FileRecord[] = []
    for (const inputId of inputIds) {
      const file = this.fileForInput(inputId)
      if (file) out.push(file)
    }
    return out
  }
}
