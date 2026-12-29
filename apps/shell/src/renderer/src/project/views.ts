import type { ProjectId } from '@genoffice/project-store'
import type { BundleSnapshot } from '@genoffice/project-store/bundle-api'

/** A section of the project's settings */
export type ProjectSettingsSection =
  'general' | 'work' | 'instructions' | 'memory' | 'files' | 'chats'

/** What the middle of a project's tab shows. One at a time: none opens on top of another */
export type ProjectView =
  | { kind: 'documents' }
  | { kind: 'pick' }
  /** the places to align; `shared` (ids) and `path` narrow them */
  | { kind: 'align'; shared?: string[]; path?: string }
  /** the changed places of one document */
  | { kind: 'changes'; path: string }
  | { kind: 'suggest' }
  /** the documents the AI is about to write; `quiet`: it opened by itself, the focus stays */
  | { kind: 'plan'; quiet?: boolean }
  /** what the AI asks about one of them (its id) */
  | { kind: 'question'; id: string }
  /** a draft of the instructions */
  | { kind: 'draft' }
  /** `added`: sentences that were just taken into the instructions */
  | { kind: 'settings'; section?: ProjectSettingsSection; added?: number }

export type ShowView = (view: ProjectView) => void

/** What every view of the middle that works on the documents gets */
export interface BundleViewProps {
  projectId: ProjectId
  /** the project as last read; a newer one arrives while the view is open */
  snapshot: BundleSnapshot
  /** back to the documents, with the focus where it was */
  onBack: () => void
  /** another view in the place of this one */
  onShow: ShowView
}
