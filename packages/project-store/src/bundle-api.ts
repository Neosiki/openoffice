/**
 * Linked documents of a project (decision 0287): the contract between the shell
 * main process and the two screens that show them, the project's tab and home's
 * project list.
 *
 * A project keeps shared content (a date, a time, an amount, a place name) and
 * the documents it is written in. When a shared value changes, main finds where
 * the documents still hold the old one, shows it, and changes those characters
 * only after the person presses the button. Everything here runs without an AI.
 *
 * Types and constants only: no Electron, no file system. Main identifies the
 * calling window from the IPC sender. A request names a project, documents by the
 * folder-relative paths main gave out, and places by ids main minted for one
 * preview; it never carries a file path of the renderer's own.
 */
import type { ProjectId, ProjectIdArgs, ProjectTrustDecision } from './folder-api.js'

// ────────────────────────────────────────────────────────────
// Shared content
// ────────────────────────────────────────────────────────────

export type SharedKind = 'date' | 'time' | 'amount' | 'text'

/** One value of a shared item, the current one or an old one */
export interface HeldValue {
  /** date: `YYYY-MM-DD`; time: `HH:MM`, 24 hours; amount: a positive integer; text: one line */
  value: string | number
  /** Amounts only: ISO 4217 (`KRW` when the file does not say) */
  currency?: string
  /** Texts only: the short form the documents use for the same thing */
  short?: string
}

export const SHARED_LIMITS = {
  items: 100,
  nameChars: 40,
  textChars: 200,
  shortMinChars: 2,
  shortChars: 60,
  oldValues: 10,
  /** Values one AI proposal may carry */
  proposed: 8,
  /** Characters of shared content one AI request may carry */
  promptChars: 2_000,
} as const

// ────────────────────────────────────────────────────────────
// Places in documents
// ────────────────────────────────────────────────────────────

/** `sure`: ticked when shown; `check`: shown with its reason and not ticked */
export type PlaceTier = 'sure' | 'check'

/** Why a place is left for the person to decide */
export type CheckReason =
  /** "last year", "next year" and the like stand before it */
  | 'other-year-word'
  /** The paragraph names another year and the place names none */
  | 'other-year-nearby'
  | 'two-digit-year'
  | 'no-weekday'
  /** The weekday written beside it is not that day's weekday */
  | 'wrong-weekday'
  /** A weekday word stands beside it that cannot be written anew */
  | 'unknown-weekday'
  | 'day-month-order'
  | 'no-meridiem'
  /** One side of a range that would end before it starts, or whose other side cannot be read */
  | 'range'
  /** An amount without a currency */
  | 'bare-number'
  /** The new amount does not come out even in the unit used here */
  | 'inexact'
  | 'part-of-word'
  /** The old short form, while the new value has none: the new text is the full value */
  | 'no-short'
  /** An old value that is another item's current value */
  | 'same-as-other'
  /** The old value of two items that both changed: only one of them can take the place */
  | 'two-items'
  /** The same date runs down a sheet column (a ledger, a rota) */
  | 'repeated-column'
  /** A plain number cell other cells may count with */
  | 'number-cell'
  /** Left as it was once, and the shared value changed again since */
  | 'kept-before'

/** Why the app shows a place and does not change it */
export type ManualReason =
  | 'formula'
  | 'sheet-name'
  | 'auto-date'
  | 'field'
  /** A chart's items and numbers live in a workbook inside the document */
  | 'chart-data'
  /** HTML attributes, scripts, styles and comments; Markdown code */
  | 'code'
  /** The file is not UTF-8 */
  | 'encoding'
  /** A format the app does not change this way (ODT, PDF, ...) */
  | 'format'
  | 'file-name'

/** The part of a document a place sits in */
export type PlaceArea =
  | 'body'
  | 'table'
  | 'header'
  | 'footer'
  | 'footnote'
  | 'endnote'
  | 'textbox'
  | 'comment'
  | 'slide'
  | 'notes'
  | 'master'
  | 'chart'
  | 'cell'
  | 'sheet-header'
  | 'sheet-name'
  | 'formula'
  | 'field'
  | 'topic'
  | 'topic-note'
  | 'code'
  | 'file-name'
  | 'other'

export interface PlaceWhere {
  area: PlaceArea
  /** 1-based */
  slide?: number
  sheet?: string
  cell?: string
}

/** Why a document is left out of an alignment, or could not take it back */
export type DocumentRefusal =
  | 'password'
  | 'distribution'
  | 'signed'
  | 'read-only'
  /** Another program holds the file */
  | 'locked'
  | 'cloud-only'
  | 'damaged'
  /** The app has no way to read the text of this kind of file */
  | 'unsupported'
  | 'too-large'
  /** A link, a junction, or a file with a second hard link */
  | 'linked-file'
  | 'unsaved'
  /** A crash-recovery copy waits for the person's answer */
  | 'recovery'
  /** Open in a window of its own */
  | 'detached'
  | 'ai-busy'
  /** The file changed after it was shown */
  | 'changed-since'
  /** The copy or the record made before writing could not be made */
  | 'no-copy'
  /** The new bytes did not pass the checks made before writing */
  | 'check-failed'
  | 'write-failed'
  /** Became a reference document meanwhile */
  | 'not-made'
  /** Became hidden or ignored meanwhile */
  | 'hidden-file'
  | 'gone'

// ────────────────────────────────────────────────────────────
// What the project tab shows
// ────────────────────────────────────────────────────────────

export type DocumentRole = 'made' | 'reference'

export interface SharedLinkView {
  /** Folder-relative path of the workbook */
  path: string
  /** The row's name ("Total") */
  label: string
  status: 'ok' | 'lost' | 'empty' | 'not-a-number' | 'missing'
  /** The cell's stored value moved on; taken over only when the person says so */
  changed?: { from: string; to: string }
  /** The person changed the shared value by hand */
  differs: boolean
}

export interface SharedRow extends HeldValue {
  id: string
  kind: SharedKind
  name: string
  /** The person's choice: false keeps it from every AI request */
  ai: boolean
  /** Written in a document that hides something, so it never goes to an AI */
  heldBack?: { path: string }
  /** Where it is written now, with the current and the old values */
  documents: number
  places: number
  /** Sure places that still hold an old value */
  oldPlaces: number
  checkPlaces: number
  /** Written in no document: the screen asks what the documents say now */
  nowhere: boolean
  link?: SharedLinkView
}

export type DocumentState =
  | { kind: 'blocked'; why: DocumentRefusal }
  | { kind: 'old'; count: number }
  /** The person wrote another value in this document only */
  | { kind: 'differs'; shared: string[] }
  /** Changed by the app and not confirmed yet */
  | { kind: 'changed'; count: number }
  | { kind: 'idle'; editedAt: string }

export interface DocumentRow {
  /** Folder-relative, `/` separated */
  path: string
  name: string
  /** Lowercase, without the dot */
  ext: string
  /** Names of what it was made from */
  madeFrom: string[]
  /** The app moved it here after the person edited it; shown once (see `seenMove`) */
  movedByApp: boolean
  /** Places per shared item id, old and current together */
  places: Record<string, number>
  state: DocumentState
  /**
   * Unconfirmed changed places, also when another state is shown. When an AI's changes were
   * only left: how many
   */
  changed: number
  /**
   * When an AI was among those that changed it: the summary of its newest run, and how many
   * places were left as the person wrote them. `onlyLeft`: nothing was changed at all
   */
  byAi?: { summary: string; left: number; onlyLeft: boolean }
}

export interface BundleSnapshot {
  status: 'ok'
  project: { id: ProjectId; name: string; folderPath: string }
  trust: ProjectTrustDecision
  /** `.ieumoffice/` cannot be written */
  unwritable: boolean
  /** `bundle.json` was written by a newer app: shown, never changed */
  newer: boolean
  /** No document has been picked yet */
  firstTime: boolean
  shared: SharedRow[]
  made: DocumentRow[]
  /** The most recent reference documents */
  reference: DocumentRow[]
  /** Files of the folder not listed above */
  otherCount: number
  suggestionCount: number
  /** Documents are still being read; `onChanged` follows */
  counting: boolean
  /** ISO 4217: what a new amount starts with */
  defaultCurrency: string
}

export type OpenBundleResult = BundleSnapshot | { status: 'missing' }

/** A document the person may pick to be kept in line */
export interface PickableDocument {
  path: string
  name: string
  ext: string
  editedAt: string
  /** Ticked when the list opens */
  picked: boolean
}

// ────────────────────────────────────────────────────────────
// Changing the shared content
// ────────────────────────────────────────────────────────────

export type BundleFailure = 'missing' | 'unwritable' | 'newer' | 'full' | 'invalid'

export type BundleDone = { status: 'ok' } | { status: BundleFailure }

export interface SharedInput {
  /** Absent for a new item. The kind of an existing item cannot change */
  id?: string
  kind: SharedKind
  name: string
  /** As the person wrote or picked it; main reads it */
  raw: string
  currency?: string
  short?: string
  ai?: boolean
}

export type SaveSharedResult =
  | {
      status: 'ok'
      id: string
      /** Names of other items with the same current value */
      sameAs: string[]
      /** No document holds the value */
      nowhere: boolean
      /** Places that hold an old value now: more than 0 opens the places to align */
      toAlign: number
    }
  | { status: 'invalid'; field: 'value' | 'name' | 'short' | 'currency' }
  | { status: 'missing' | 'unwritable' | 'newer' | 'full' }

/** A value the documents repeat, offered as shared content */
export interface SharedSuggestion {
  /** `<kind>:<value>`, for amounts `amount:<currency>:<value>`; also what "do not show again" keeps */
  key: string
  kind: Exclude<SharedKind, 'text'>
  name: string
  value: string | number
  currency?: string
  documents: number
  places: number
  /** One sentence per document, up to three */
  examples: { path: string; before: string; hit: string; after: string }[]
  /** A workbook cell that holds the same amount */
  link?: { path: string; label: string }
}

// ────────────────────────────────────────────────────────────
// Aligning
// ────────────────────────────────────────────────────────────

export interface PreviewPlace {
  /** Minted for this preview */
  id: string
  sharedId: string
  where: PlaceWhere
  before: string
  was: string
  now: string
  after: string
  tier: PlaceTier
  reason?: CheckReason
  /** Items the reason names (`same-as-other`, `two-items`) */
  others?: string[]
  /** Places that cannot be ticked together with this one */
  rivals?: string[]
}

export interface PreviewNear {
  sharedId: string
  where: PlaceWhere
  before: string
  text: string
  after: string
}

export interface PreviewManual {
  sharedId: string
  where: PlaceWhere
  before: string
  was: string
  after: string
  why: ManualReason
}

/** A place that still holds an old value after an alignment */
export type LeftPlace = Omit<PreviewManual, 'why'>

export interface PreviewDocument {
  path: string
  name: string
  /** Open in a tab: aligning opens it again and its undo history is gone */
  open: boolean
  /** Change tracking is on or left over: nothing is ticked until the person ticks the document */
  tracked: boolean
  refused?: DocumentRefusal
  places: PreviewPlace[]
  near: { shown: PreviewNear[]; more: number }
  manual: PreviewManual[]
  /** Places the person left as they are */
  kept: number
}

export interface AlignPreview {
  status: 'ok'
  previewId: string
  /** Old short forms whose new value has none yet */
  askShort: { sharedId: string; short: string }[]
  documents: PreviewDocument[]
  /** Reference documents that hold an old value; they are never changed */
  references: number
  unread: { path: string; why: DocumentRefusal }[]
}

export type PreviewResult = AlignPreview | { status: 'missing' }

export interface AlignedDocument {
  path: string
  changed: number
  refused?: DocumentRefusal
  /** Changed on disk, but the open tab still shows the old text */
  reopen?: 'stuck'
  /** Found by reading the written file again */
  left: { old: LeftPlace[]; check: number; manual: number; near: number }
}

export type AlignResult =
  | { status: 'ok'; documents: AlignedDocument[]; kept: number; references: number }
  /** `busy`: another alignment runs; `stale`: the preview is no longer known */
  | { status: 'busy' | 'stale' | 'missing' | 'invalid' }

// ────────────────────────────────────────────────────────────
// Changed places: confirm, take back
// ────────────────────────────────────────────────────────────

/** A text of an AI that is not in the document */
export interface LeftText {
  id: string
  where: PlaceWhere
  /** What is there; '' when nothing is, as for a line that was to be added */
  now: string
  /** '' for a line that was to be removed */
  wanted: string
  /** `takeLeft` cannot put it in: the person copies the text */
  byHand?: true
}

export interface ChangeRun {
  id: string
  /** ISO 8601 */
  at: string
  /** As they were named at that time; an item may be gone since */
  shared: { id: string; name: string }[]
  /** `was` is '' for a line that was added, `now` for one that was removed */
  places: { where: PlaceWhere; before: string; was: string; now: string; after: string }[]
  /** Set when an AI changed the document, and not an alignment */
  byAi?: {
    /** What is different, in its one short line */
    summary: string
    /** Places the person changed meanwhile: theirs stayed */
    left: LeftText[]
  }
}

export interface ChangeList {
  path: string
  /** False when the file is gone or renamed: the copy can still be saved elsewhere */
  exists: boolean
  /** Open in a tab: taking back opens it again and its undo history is gone */
  open: boolean
  /** Newest first; only the newest one with places can be taken back */
  runs: ChangeRun[]
  /** The last taking back can itself be undone */
  undo?: { at: string }
}

export type RevertResult =
  | { status: 'ok'; reopen?: 'stuck' }
  /** The document was edited since: those edits would go too */
  | { status: 'ask'; reason: 'changed-since' }
  | { status: 'refused'; why: DocumentRefusal }
  | { status: 'nothing' | 'missing' }

export type TakeLeftResult =
  | { status: 'ok'; reopen?: 'stuck' }
  /** `changed-since`: it does not read as it was shown, and `changes` tells how it does now */
  | { status: 'refused'; why: DocumentRefusal | 'tracked' | 'hides' }
  | { status: 'nothing' | 'missing' }

// ────────────────────────────────────────────────────────────
// What an AI may propose
// ────────────────────────────────────────────────────────────

/** One change an AI proposes; the person decides on a card */
export interface ProposedShared {
  id?: string
  name?: string
  kind: SharedKind
  raw: string
  currency?: string
  short?: string
  /** The file it was read in, as the AI names it */
  from?: string
}

/** Goes back to the AI, so it never holds a current value */
export type ProposeResult =
  | { status: 'ok'; proposalId: string; items: { name: string; kind: SharedKind; to: string }[] }
  | { status: 'invalid'; why: string }

/** What the card draws */
export interface ProposalView {
  id: string
  /** `unknown`: made on another PC, or too long ago */
  state: 'open' | 'applied' | 'dismissed' | 'unknown'
  items: {
    sharedId?: string
    name: string
    kind: SharedKind
    /** The current value; absent for a new item */
    now?: string
    to: string
    from?: string
  }[]
}

// ────────────────────────────────────────────────────────────
// The bridge
// ────────────────────────────────────────────────────────────

export interface SharedRef extends ProjectIdArgs {
  id: string
}

export interface BundleDocumentRef extends ProjectIdArgs {
  path: string
}

export interface PreviewPlacesArgs extends ProjectIdArgs {
  previewId: string
  placeIds: string[]
}

export type WorkspaceView = 'documents' | 'align' | 'settings'

/** What the project's tab is asked to show. Only main asks for the changes of one document */
export type ShownView = { view: WorkspaceView } | { view: 'changes'; path: string }

/** Unconfirmed and old places as last counted, for home's list */
export type BundleCounts = Record<ProjectId, { old: number; unconfirmed: number }>

export interface ProjectBundleApi {
  // ---- the project's tab ----
  open(args: ProjectIdArgs): Promise<OpenBundleResult>
  saveShared(args: ProjectIdArgs & { shared: SharedInput }): Promise<SaveSharedResult>
  /** "What do the documents say now?" for a value no document holds */
  setWas(args: SharedRef & { raw: string; currency?: string }): Promise<SaveSharedResult>
  /** The short form of the current value, asked above the places to align */
  setShort(args: SharedRef & { short: string }): Promise<SaveSharedResult>
  /** Takes the item off the list; no document changes */
  removeShared(args: SharedRef): Promise<BundleDone>
  unlinkShared(args: SharedRef): Promise<BundleDone>
  /** Takes over the value the linked cell has now */
  acceptLinked(args: SharedRef): Promise<BundleDone>
  suggestions(args: ProjectIdArgs): Promise<SharedSuggestion[]>
  addSuggestions(
    args: ProjectIdArgs & { items: { key: string; name: string; link: boolean }[] },
  ): Promise<BundleDone>
  dismissSuggestion(args: ProjectIdArgs & { key: string }): Promise<BundleDone>
  pickable(args: ProjectIdArgs): Promise<PickableDocument[]>
  setRoles(
    args: ProjectIdArgs & { documents: { path: string; role: DocumentRole }[] },
  ): Promise<BundleDone>
  /** The "moved to the documents you make" line was shown */
  seenMove(args: BundleDocumentRef): Promise<BundleDone>
  /** Finds the places. `shared` or `path` narrows it to those items or that document */
  preview(args: ProjectIdArgs & { shared?: string[]; path?: string }): Promise<PreviewResult>
  /** Writes documents: only ever called from the person's click */
  apply(args: PreviewPlacesArgs): Promise<AlignResult>
  /** Leaves places as they are and stops counting them */
  keep(args: PreviewPlacesArgs): Promise<BundleDone>
  forgetKept(args: ProjectIdArgs & { shared?: string; path?: string }): Promise<BundleDone>
  /** Answers a document that says something else: bring the others in line, or leave it so */
  answerDiffers(args: BundleDocumentRef & { answer: 'align' | 'keep' }): Promise<BundleDone>
  changes(args: BundleDocumentRef): Promise<ChangeList | null>
  confirmChanges(args: BundleDocumentRef): Promise<BundleDone>
  /** Puts one text of an AI in where the person's own stayed: `run` and `left` as `changes` told */
  takeLeft(args: BundleDocumentRef & { run: string; left: string }): Promise<TakeLeftResult>
  /** Writes the document back as it was before the newest change of the app */
  revert(args: BundleDocumentRef & { force: boolean }): Promise<RevertResult>
  undoRevert(args: BundleDocumentRef & { force: boolean }): Promise<RevertResult>
  /** Saves the copy of a document that is gone somewhere the person picks */
  exportCopy(args: BundleDocumentRef): Promise<BundleDone>
  proposals(args: ProjectIdArgs & { ids: string[] }): Promise<ProposalView[]>
  settleProposal(
    args: ProjectIdArgs & { id: string; answer: { accept: number[] } | 'dismiss' },
  ): Promise<BundleDone>
  openDocument(args: BundleDocumentRef): Promise<BundleDone>

  // ---- one AI run of the project's tab ----
  /** Checks and keeps a proposal; carries the run scope main minted, never a project id */
  propose(args: { scope: string; items: ProposedShared[] }): Promise<ProposeResult>

  // ---- home ----
  /** Reads no document */
  lastCounts(): Promise<BundleCounts>
  openWorkspace(args: ProjectIdArgs & { view?: WorkspaceView }): Promise<BundleDone>

  // ---- events ----
  /** Something shown may have changed: call `open` again */
  onChanged(listener: (event: ProjectIdArgs) => void): () => void
  /** Another window or an editor's tab asks this tab to show a view */
  onShowView(listener: (event: ProjectIdArgs & ShownView) => void): () => void
}

export type ProjectBundleEventMethod = 'onChanged' | 'onShowView'

export const PROJECT_BUNDLE_EVENTS = {
  onChanged: 'projectBundle:event:changed',
  onShowView: 'projectBundle:event:showView',
} as const satisfies Record<ProjectBundleEventMethod, `projectBundle:event:${string}`>

export const PROJECT_BUNDLE_CHANNELS = {
  open: 'projectBundle:open',
  saveShared: 'projectBundle:saveShared',
  setWas: 'projectBundle:setWas',
  setShort: 'projectBundle:setShort',
  removeShared: 'projectBundle:removeShared',
  unlinkShared: 'projectBundle:unlinkShared',
  acceptLinked: 'projectBundle:acceptLinked',
  suggestions: 'projectBundle:suggestions',
  addSuggestions: 'projectBundle:addSuggestions',
  dismissSuggestion: 'projectBundle:dismissSuggestion',
  pickable: 'projectBundle:pickable',
  setRoles: 'projectBundle:setRoles',
  seenMove: 'projectBundle:seenMove',
  preview: 'projectBundle:preview',
  apply: 'projectBundle:apply',
  keep: 'projectBundle:keep',
  forgetKept: 'projectBundle:forgetKept',
  answerDiffers: 'projectBundle:answerDiffers',
  changes: 'projectBundle:changes',
  confirmChanges: 'projectBundle:confirmChanges',
  takeLeft: 'projectBundle:takeLeft',
  revert: 'projectBundle:revert',
  undoRevert: 'projectBundle:undoRevert',
  exportCopy: 'projectBundle:exportCopy',
  proposals: 'projectBundle:proposals',
  settleProposal: 'projectBundle:settleProposal',
  openDocument: 'projectBundle:openDocument',
  propose: 'projectBundle:propose',
  lastCounts: 'projectBundle:lastCounts',
  openWorkspace: 'projectBundle:openWorkspace',
} as const satisfies Record<
  Exclude<keyof ProjectBundleApi, ProjectBundleEventMethod>,
  `projectBundle:${string}`
>

/** The only requests home's window may make; the rest belong to the project's own tab */
export const PROJECT_BUNDLE_HOME_METHODS = [
  'lastCounts',
  'openWorkspace',
] as const satisfies readonly (keyof typeof PROJECT_BUNDLE_CHANNELS)[]

/** The global name the shell's preload exposes the bridge under (`window.projectBundleApi`) */
export const PROJECT_BUNDLE_BRIDGE_KEY = 'projectBundleApi'

// ────────────────────────────────────────────────────────────
// `.ieumoffice/bundle.json`
// ────────────────────────────────────────────────────────────

export const BUNDLE_FORMAT_VERSION = 1
export const BUNDLE_FILE = 'bundle.json'

export const BUNDLE_LIMITS = {
  documents: 2_000,
  kept: 2_000,
  dismissed: 500,
  /** A larger file is not read */
  fileBytes: 1_048_576,
} as const

/** A workbook cell a shared value came from */
export interface SharedCellRef {
  /** Folder-relative, `/` separated */
  path: string
  sheet: string
  cell: string
  /** The row's name: finds the cell again after rows were added */
  label: string
}

/** Unknown keys and entries stay in the file as they are and are not used */
export interface StoredSharedItem extends HeldValue {
  id: string
  name: string
  kind: SharedKind
  /** Newest first */
  was: HeldValue[]
  from?: SharedCellRef
  /** Absent: it goes to AI requests */
  ai?: boolean
}

export interface StoredBundleDocument {
  path: string
  role: DocumentRole
  /** Who decided the role; `person` is never overruled by the app */
  by: 'app' | 'person'
  /** Folder-relative paths of what it was made from */
  madeFrom?: string[]
}

/** A place the person left as it is */
export interface StoredKeptPlace {
  path: string
  /** Shared item id */
  id: string
  /** The value left there */
  value: string | number
  /** The shared value at that time */
  against: string | number
  /** First 16 hex digits of the SHA-256 of the paragraph */
  text: string
}

export interface StoredBundle {
  version: number
  shared: StoredSharedItem[]
  documents: StoredBundleDocument[]
  kept: StoredKeptPlace[]
  /** Suggestion keys not to show again */
  dismissed: string[]
}
