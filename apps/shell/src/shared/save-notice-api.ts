/**
 * The line under the tab strip after a person changed a shared value in one document of a
 * project by hand, while other documents still hold the old one.
 *
 * The line is DOM of the shell's page, which the editor views paint over. So main moves the
 * view of that document down (`TabManager.setLineAbove`) and says where the line stands; the
 * page draws it there and says how high it came out. The page answers with the number of the
 * line only: main knows which project, document and values it is about.
 *
 * No Electron, Node or DOM imports: the page, the preload and main read this module.
 */
import type { HeldValue, SharedKind } from '@genoffice/project-store/bundle-api'

export interface SaveNoticeValue extends Pick<HeldValue, 'value' | 'currency'> {
  /** As the person named the item; '' for one without a name */
  name: string
  kind: SharedKind
}

export interface SaveNotice {
  /** Never given twice */
  number: number
  project: string
  /** What the document says now; never empty */
  values: SaveNoticeValue[]
  /** How many other documents hold an old value, and in how many places */
  documents: number
  places: number
  /** The first value belongs to a cell of this workbook, which says something else */
  link?: { file: string; label: string }
}

/** The line above a document an AI changes for its project, and after that */
export interface AiNotice {
  /** Never given twice, also not when `ai` is another one: the page says each number once */
  number: number
  /**
   * `changing`: it works on the document; `ready`: the changes are made and wait until the
   * document is saved; `changed`: they are in it, and the tab opened it again
   */
  ai: 'changing' | 'ready' | 'changed'
  /** Only with `changed`: places it changed, and those left as the person wrote them meanwhile */
  made?: number
  kept?: number
  /** Only with `changed`: the tab could not open it again and shows the text of before */
  reopen?: 'stuck'
}

/** Where a line stands in the window, in its CSS px */
export interface LineRect {
  left: number
  top: number
  width: number
  /** A longer line scrolls: the document keeps room */
  maxHeight: number
}

export type SaveNoticeLine = (SaveNotice | AiNotice) & LineRect

/**
 * `align` is not offered with a `link`, and `open` only then. An `AiNotice` has `stop` until the
 * document is `changed`, then `check`, which shows the changed places in the project's tab
 */
export const SAVE_NOTICE_ANSWERS = ['align', 'keep', 'open', 'close', 'stop', 'check'] as const
export type SaveNoticeAnswer = (typeof SAVE_NOTICE_ANSWERS)[number]

export interface SaveNoticeApi {
  /** The lines on screen now, one for each document in sight that has one */
  get(): Promise<SaveNoticeLine[]>
  onChanged(listener: (lines: SaveNoticeLine[]) => void): () => void
  answer(number: number, answer: SaveNoticeAnswer): void
  /** How high the line is drawn, in CSS px of the window */
  measured(number: number, height: number): void
  /** Main gave the keyboard to the page for this line (`SAVE_NOTICE_KEY`) */
  onFocus(listener: (number: number) => void): () => void
  /** The person goes back to the document without an answer */
  leave(): void
}

export const SAVE_NOTICE_CHANNELS = {
  /** invoke: SaveNoticeLine[] */
  get: 'save-notice:get',
  /** push: SaveNoticeLine[] */
  changed: 'save-notice:changed',
  /** send: number, SaveNoticeAnswer */
  answer: 'save-notice:answer',
  /** send: number, number */
  measured: 'save-notice:measured',
  /** push: number */
  focus: 'save-notice:focus',
  /** send: void */
  leave: 'save-notice:leave',
} as const

/**
 * Goes from the document to its line. No editor uses it, and it is taken only while there is
 * a line: an editor keeps Tab for itself, so nothing else leads out of it.
 */
export const SAVE_NOTICE_KEY = 'Ctrl+F6'
/** The same as `aria-keyshortcuts` names it */
export const SAVE_NOTICE_ARIA_KEY = 'Control+F6'

/** The global name the shell's preload exposes the bridge under */
export const SAVE_NOTICE_BRIDGE_KEY = 'aiOfficeSaveNotice'
