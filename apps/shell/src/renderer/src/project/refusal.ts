import type { DocumentRefusal } from '@genoffice/project-store/bundle-api'
import type { ProjectTabKeys } from '../i18n/project-tab/types'

/** What the person can do about it: `open` the document, or have the app try `again` */
export type RefusalStep = 'open' | 'again'

export interface RefusalText {
  /** the sentence, in the strings of `documents` */
  why: ProjectTabKeys['documents']
  step?: RefusalStep
}

/** Why the app cannot change a document, said to the person */
export const REFUSALS: Record<DocumentRefusal, RefusalText> = {
  password: { why: 'whyPassword', step: 'open' },
  distribution: { why: 'whyDistribution' },
  signed: { why: 'whySigned' },
  'read-only': { why: 'whyReadOnly' },
  locked: { why: 'whyLocked', step: 'again' },
  'cloud-only': { why: 'whyCloudOnly', step: 'open' },
  damaged: { why: 'whyDamaged' },
  unsupported: { why: 'whyUnsupported' },
  'too-large': { why: 'whyTooLarge' },
  'linked-file': { why: 'whyLinkedFile' },
  unsaved: { why: 'whyUnsaved', step: 'open' },
  recovery: { why: 'whyRecovery', step: 'open' },
  detached: { why: 'whyDetached', step: 'open' },
  'ai-busy': { why: 'whyAiBusy', step: 'again' },
  'changed-since': { why: 'whyChangedSince', step: 'again' },
  'no-copy': { why: 'whyNoCopy', step: 'again' },
  'check-failed': { why: 'whyCheckFailed' },
  'write-failed': { why: 'whyWriteFailed', step: 'again' },
  'not-made': { why: 'whyNotMade' },
  'hidden-file': { why: 'whyHiddenFile' },
  gone: { why: 'whyGone', step: 'again' },
}
