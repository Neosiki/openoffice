import type { Lang } from '@genoffice/i18n'
import type { en as ai } from './ai/en'
import type { en as align } from './align/en'
import type { en as changes } from './changes/en'
import type { en as documents } from './documents/en'
import type { en as notice } from './notice/en'
import type { en as proposal } from './proposal/en'
import type { en as settings } from './settings/en'
import type { en as shared } from './shared/en'
import type { en as shell } from './shell/en'
import type { en as suggest } from './suggest/en'
import type { en as work } from './work/en'
import type { en as workEdit } from './workEdit/en'
import type { en as workPanel } from './workPanel/en'
import type { en as workSigns } from './workSigns/en'

/** The keys of each part of the project tab, as its English file has them */
export interface ProjectTabKeys {
  /** the frame: the head, going back, what holds for the whole project */
  shell: keyof typeof shell
  /** the shared content and its editor */
  shared: keyof typeof shared
  /** picking documents, both lists of documents, why one cannot be changed */
  documents: keyof typeof documents
  /** the places to align */
  align: keyof typeof align
  /** the changed places of one document */
  changes: keyof typeof changes
  /** values the documents repeat */
  suggest: keyof typeof suggest
  settings: keyof typeof settings
  /** the AI panel beside the documents */
  ai: keyof typeof ai
  /** the card of an AI's proposal */
  proposal: keyof typeof proposal
  /** the line under the tab strip after a save */
  notice: keyof typeof notice
  /** documents handed to the AI: the plan, how far they are, its questions */
  work: keyof typeof work
  /** the same for documents that exist: changing them, what was left, sources that changed */
  workEdit: keyof typeof workEdit
  /** the same in the AI panel and the settings; drafting the instructions */
  workPanel: keyof typeof workPanel
  /** its signs outside the project's tab: on the tab strip and in home's list */
  workSigns: keyof typeof workSigns
}

export type ProjectTabGroup = keyof ProjectTabKeys

/** What one part of the tab says: every language with every key of its English file */
export type ProjectTabTable<Text> = Readonly<Record<Lang, Readonly<Record<keyof Text, string>>>>

export type ProjectTabStrings = {
  readonly [G in ProjectTabGroup]: Readonly<
    Record<Lang, Readonly<Record<ProjectTabKeys[G], string>>>
  >
}
