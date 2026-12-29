import type { ProjectId } from '@genoffice/project-store'
import type { BundleDone } from '@genoffice/project-store/bundle-api'
import {
  WORK_LIMITS,
  type ProposeRuleResult,
  type RuleCard,
} from '@genoffice/project-store/work-api'
import { hasAddress } from '../../../shared/rule-address'
import type { BundleState, RuleState } from '../bundle/state'
import type { ProjectGuide, RulesRefusal } from '../project-guide'
import { cleanRule } from './rule-text'

export interface RuleCardsDeps {
  guide: Pick<ProjectGuide, 'rulesRefusal'>
  state: Pick<BundleState, 'of' | 'change'>
  newId(): string
  /** Writes the sentence at the end of the instructions */
  add(projectId: ProjectId, rule: string): Promise<BundleDone>
}

const REFUSED: Record<RulesRefusal, string> = {
  missing: 'The project is not there any more.',
  without: 'The person uses this project without its instructions.',
  unwritable: 'The instructions of this project cannot be written.',
}

/**
 * Sentences for the instructions an AI proposes because the person asked for a rule. They wait
 * on this PC until the person answers the card, once; no file changes before.
 */
export class RuleCards {
  private readonly settling = new Set<string>()

  constructor(private readonly deps: RuleCardsDeps) {}

  async propose(projectId: ProjectId, given: string): Promise<ProposeRuleResult> {
    const refusal = await this.deps.guide.rulesRefusal(projectId)
    if (refusal) return { status: 'invalid', why: REFUSED[refusal] }
    const text = cleanRule(given)
    if (!text) {
      const why = `A rule is one sentence on one line, at most ${WORK_LIMITS.ruleChars} characters.`
      return { status: 'invalid', why }
    }
    const ruleId = this.deps.newId()
    this.deps.state.change(projectId, ({ rules }) => {
      rules.push({ id: ruleId, state: 'open', text })
    })
    return { status: 'ok', ruleId }
  }

  views(projectId: ProjectId, ids: readonly string[]): RuleCard[] {
    return ids.map((id) => {
      const rule = this.find(projectId, id)
      if (!rule) return { id, state: 'unknown', text: '', hasAddress: false }
      return { id, state: rule.state, text: rule.text, hasAddress: hasAddress(rule.text) }
    })
  }

  /** The person's answer; one that could not be carried out may be given again */
  async settle(projectId: ProjectId, id: string, take: boolean): Promise<BundleDone> {
    const rule = this.find(projectId, id)
    if (rule?.state !== 'open' || this.settling.has(id)) return { status: 'invalid' }
    if (!take) {
      this.close(projectId, id, 'dismissed')
      return { status: 'ok' }
    }
    this.settling.add(id)
    try {
      const done = await this.deps.add(projectId, rule.text)
      if (done.status === 'ok') this.close(projectId, id, 'taken')
      return done
    } finally {
      this.settling.delete(id)
    }
  }

  private find(projectId: ProjectId, id: string): RuleState | undefined {
    return this.deps.state.of(projectId).rules.find((rule) => rule.id === id)
  }

  private close(projectId: ProjectId, id: string, state: 'taken' | 'dismissed'): void {
    this.deps.state.change(projectId, ({ rules }) => {
      const rule = rules.find((each) => each.id === id)
      if (rule) rule.state = state
    })
  }
}
