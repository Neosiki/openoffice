import type { ProjectId } from '@genoffice/project-store'
import type { BundleDone } from '@genoffice/project-store/bundle-api'
import {
  WORK_LIMITS,
  type DraftFile,
  type ProposeRuleResult,
  type RuleCard,
  type RulesDraft,
  type WorkStart,
} from '@genoffice/project-store/work-api'
import type { BundleState } from '../bundle/state'
import type { ProjectGuide } from '../project-guide'
import { RulesDrafts, type DraftDeps } from './draft'
import { RuleCards } from './rule-cards'
import { cleanRule, withRules } from './rule-text'

/**
 * What the app writes into a project's instructions besides the person's own editing: sentences
 * of a draft it made from their documents, and a rule they asked for in the conversation. The
 * instructions belong to the person (decision 0088), so each is written on their click only.
 */
export interface ProjectRulesDeps extends DraftDeps {
  guide: Pick<ProjectGuide, 'aiVisibility' | 'rulesRefusal' | 'changeInstructions'>
  /** The bundle service's: one file has one owner */
  state: Pick<BundleState, 'of' | 'change'>
  /** Sentences were taken into the instructions: windows that show them read them again */
  instructionsChanged(projectId: ProjectId): void
}

/** See `ProjectWorkApi`; the gate of the AI panels comes before `startDraft` */
export interface ProjectRules {
  draftFiles(projectId: ProjectId): Promise<DraftFile[]>
  startDraft(
    projectId: ProjectId,
    from: { paths: readonly string[] } | { about: string },
  ): Promise<WorkStart>
  draft(projectId: ProjectId): RulesDraft
  dropDraft(projectId: ProjectId): Promise<void>
  addRules(projectId: ProjectId, rules: readonly string[]): Promise<BundleDone>
  proposeRule(projectId: ProjectId, rule: string): Promise<ProposeRuleResult>
  rules(projectId: ProjectId, ids: readonly string[]): RuleCard[]
  settleRule(projectId: ProjectId, id: string, take: boolean): Promise<BundleDone>
  /** The app ends: resolves once no draft is being written any more */
  close(): Promise<void>
}

export function createProjectRules(deps: ProjectRulesDeps): ProjectRules {
  const add = async (projectId: ProjectId, given: readonly string[]): Promise<BundleDone> => {
    const rules = given.flatMap((text) => cleanRule(text) ?? [])
    if (rules.length === 0 || rules.length < given.length || rules.length > WORK_LIMITS.rules) {
      return { status: 'invalid' }
    }
    const done = await deps.guide.changeInstructions(projectId, (text) => withRules(text, rules))
    if (done === 'ok') deps.instructionsChanged(projectId)
    return { status: done === 'without' ? 'invalid' : done }
  }
  const drafts = new RulesDrafts(deps)
  const cards = new RuleCards({ ...deps, add: (projectId, rule) => add(projectId, [rule]) })
  return {
    draftFiles: (projectId) => drafts.files(projectId),
    startDraft: (projectId, from) => drafts.start(projectId, from),
    draft: (projectId) => drafts.of(projectId),
    dropDraft: (projectId) => drafts.drop(projectId),
    async addRules(projectId, rules) {
      const done = await add(projectId, rules)
      if (done.status === 'ok' && drafts.of(projectId).state === 'ready') {
        await drafts.drop(projectId)
      }
      return done
    },
    proposeRule: (projectId, rule) => cards.propose(projectId, rule),
    rules: (projectId, ids) => cards.views(projectId, ids),
    settleRule: (projectId, id, take) => cards.settle(projectId, id, take),
    close: () => drafts.close(),
  }
}
