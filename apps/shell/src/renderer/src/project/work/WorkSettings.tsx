import { useId, type ReactElement, type ReactNode } from 'react'
import type { WorkAi, WorkSettings } from '@genoffice/project-store/work-api'
import { Dropdown, aiSubscriptionText, type DropdownOption } from '@genoffice/ui'
import { projectsText } from '../../i18n/strings-projects'
import { useI18n } from '../../locale'
import { useProjectAi } from '../project-ai'
import { MessageLine, useMessage } from '../view-message'
import { aiChoices, aiInUse, choiceValue, type AiInUse, type AiState } from './ai-choices'
import type { Work } from './use-work'
import { joined, useEditText, usePanelText, useWorkText } from './work-text'
import './work.css'

/** The first entry of either AI: it follows a choice made elsewhere */
const FOLLOWS = 'follows'

/** How the person hands over work in this project, written with every change */
export function WorkSettingsSection({ work }: { work: Work }): ReactElement | null {
  const tx = usePanelText()
  const edit = useEditText()
  const plan = useWorkText()
  const { message, tell, clear } = useMessage()
  const settings = work.snapshot?.settings
  if (!settings) return null

  const change = async (patch: Partial<WorkSettings>): Promise<void> => {
    clear()
    if (!(await work.changeSettings(patch))) tell({ text: tx('settingFailed') })
  }

  return (
    <>
      <MessageLine message={message} />
      <div>
        <section className="project-section" aria-labelledby="work-settings-writing">
          <div className="project-section-head">
            <h2 id="work-settings-writing">{tx('whenWriting')}</h2>
          </div>
          <div className="project-frame">
            <SwitchRow
              name={tx('ask')}
              hint={`${tx('askHint')} ${edit('askAlways')}`}
              checked={settings.ask}
              onChange={(ask) => void change({ ask })}
            />
            <PickRow
              name={edit('orderBoth')}
              lines={[settings.mode === 'turn' ? edit('turnHint') : plan('togetherHint')]}
              value={settings.mode}
              options={[
                { value: 'turn', label: plan('turn') },
                { value: 'together', label: plan('together') },
              ]}
              onPick={(mode) => void change({ mode })}
            />
            {settings.mode === 'together' && (
              <PickRow
                name={tx('cap')}
                lines={[tx('capHint')]}
                value={String(settings.cap)}
                options={[
                  { value: 'auto', label: tx('capAuto') },
                  { value: '2', label: tx('capUpTo', { count: 2 }) },
                  { value: '3', label: tx('capUpTo', { count: 3 }) },
                ]}
                onPick={(cap) => void change({ cap: cap === '2' ? 2 : cap === '3' ? 3 : 'auto' })}
              />
            )}
            <SwitchRow
              name={tx('awake')}
              hint={tx('awakeHint')}
              checked={settings.stayAwake}
              onChange={(stayAwake) => void change({ stayAwake })}
            />
            <SwitchRow
              name={tx('notify')}
              hint={tx('notifyHint')}
              checked={settings.notify}
              onChange={(notify) => void change({ notify })}
            />
          </div>
        </section>
        <AiSection settings={settings} onChange={(patch) => void change(patch)} />
      </div>
    </>
  )
}

function AiSection({
  settings,
  onChange,
}: {
  settings: WorkSettings
  onChange: (patch: Partial<WorkSettings>) => void
}): ReactElement | null {
  const { lang, t } = useI18n()
  const tx = usePanelText()
  const ai = useProjectAi()
  if (!ai.settings) return null
  const state: AiState = { settings: ai.settings, statuses: ai.connection.statuses }
  const app = aiInUse(state, null)
  const talk = aiInUse(state, settings.talkAi)
  const write = aiInUse(state, settings.writeAi ?? settings.talkAi)

  const row = (
    use: 'talkAi' | 'writeAi',
    first: string,
    lines: (string | false)[],
    now: AiInUse,
  ): ReactElement => {
    const picked = settings[use]
    const isUnusable = !!picked && !now.isUsable && !now.isChecking
    const choices = aiChoices(state, picked, lang, t)
    const options: DropdownOption[] = [
      { value: FOLLOWS, label: first },
      ...choices.map(({ value, label, isUnavailable, hasNoTools }) => {
        const cannotWrite = use === 'writeAi' && hasNoTools
        return {
          value,
          label: cannotWrite ? tx('aiCannotWrite', { name: label }) : label,
          disabled: isUnavailable || cannotWrite,
        }
      }),
    ]
    const pick = (value: string): void => {
      const next: WorkAi | null = choices.find((choice) => choice.value === value)?.ai ?? null
      onChange({ [use]: next })
    }
    return (
      <PickRow
        name={tx(use)}
        lines={[
          tx(use === 'talkAi' ? 'talkAiHint' : 'writeAiHint'),
          isUnusable && tx('aiUnusable'),
          !!picked && now.costsByUse && aiSubscriptionText(lang, 'meteredWarning'),
          ...lines,
        ]}
        value={picked ? choiceValue(picked) : FOLLOWS}
        options={options}
        onPick={pick}
      >
        {isUnusable && (
          <button type="button" className="project-link work-set-link" onClick={ai.openSettings}>
            {projectsText(lang, 'openAiSettings')}
          </button>
        )}
      </PickRow>
    )
  }

  const goesToBoth =
    settings.writeAi !== null &&
    talk.company !== null &&
    write.company !== null &&
    talk.company !== write.company
  return (
    <section className="project-section" aria-labelledby="work-settings-ai">
      <div className="project-section-head">
        <h2 id="work-settings-ai">{tx('ais')}</h2>
      </div>
      <div className="project-frame">
        {row('talkAi', [tx('talkAiApp'), app.name].filter(Boolean).join(' · '), [], talk)}
        {row(
          'writeAi',
          tx('writeAiSame'),
          [
            goesToBoth && tx('bothCompanies', { names: joined(lang, [talk.name, write.name]) }),
            write.isUsable && write.hasNoTools && tx('writeAiNoTools'),
            write.alwaysAsks && tx('alwaysAsks', { name: write.name }),
          ],
          write,
        )}
      </div>
    </section>
  )
}

function SwitchRow({
  name,
  hint,
  checked,
  onChange,
}: {
  name: string
  hint: string
  checked: boolean
  onChange: (checked: boolean) => void
}): ReactElement {
  const id = useId()
  return (
    <label className="work-set">
      <span className="work-set-text">
        <span id={`${id}-name`} className="work-set-name">
          {name}
        </span>
        <span id={`${id}-hint`} className="work-set-line">
          {hint}
        </span>
      </span>
      <input
        type="checkbox"
        checked={checked}
        aria-labelledby={`${id}-name`}
        aria-describedby={`${id}-hint`}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  )
}

function PickRow<K extends string>({
  name,
  lines,
  value,
  options,
  onPick,
  children,
}: {
  name: string
  /** what the pick means now */
  lines: (string | false)[]
  value: K
  options: DropdownOption<K>[]
  onPick: (value: K) => void
  children?: ReactNode
}): ReactElement {
  const current = options.find((option) => option.value === value)
  return (
    <div className="work-set">
      <div className="work-set-text">
        <span className="work-set-name">{name}</span>
        <div role="status">{lines.map((line, index) => line && <p key={index}>{line}</p>)}</div>
        {children}
      </div>
      <Dropdown
        className="work-set-pick"
        value={value}
        options={options}
        // it stands for all the button says, so the current pick is in it
        ariaLabel={[name, current?.label].filter(Boolean).join(': ')}
        onPick={(next) => next !== value && onPick(next)}
      />
    </div>
  )
}
