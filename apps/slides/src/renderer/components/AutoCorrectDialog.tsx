/** AutoCorrect Options…: what is corrected and formatted while text is typed, as PowerPoint's two tabs have it. */
import { useState } from 'react'
import {
  AUTOCORRECT_RULES,
  AUTOFORMAT_RULES,
  autocorrectPrefs,
  replaceEntries,
  setAutocorrectPrefs,
  setReplaceEntries,
  upsertEntry,
  type AutocorrectRule,
} from '../autocorrect'
import { useI18n, type StringKey } from '../i18n/locale'
import { Check, DialogCard, DialogTabs } from './dialog-parts'

const LABELS: Record<AutocorrectRule, StringKey> = {
  twoInitialCaps: 'appAcTwoCaps',
  capitalize: 'appAcCapitalize',
  capitalizeDays: 'appAcDays',
  replaceText: 'appAcReplaceText',
  smartQuotes: 'appAcSmartQuotes',
  fractions: 'appAcFractions',
  ordinals: 'appAcOrdinals',
  dashes: 'appAcDashes',
  hyperlinks: 'appAcHyperlinks',
  autoLists: 'appAcAutoLists',
}

export function AutoCorrectDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n()
  const [tab, setTab] = useState<'correct' | 'format'>('correct')
  const [prefs, setPrefs] = useState(autocorrectPrefs)
  const [entries, setEntries] = useState(replaceEntries)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const known = entries.find(([f]) => f === from)
  const canAdd = !!from.trim() && !!to && known?.[1] !== to
  const add = () => {
    setEntries((list) => upsertEntry(list, from, to))
    setFrom('')
    setTo('')
  }
  const rules = AUTOCORRECT_RULES.filter(
    (rule) => AUTOFORMAT_RULES.includes(rule) === (tab === 'format'),
  )
  return (
    <DialogCard
      title={t('appAcTitle')}
      onClose={onClose}
      onOk={() => {
        setAutocorrectPrefs(prefs)
        setReplaceEntries(entries)
        onClose()
      }}
    >
      <DialogTabs
        tabs={[
          ['correct', t('appAcTabAutoCorrect')],
          ['format', t('appAcTabAutoFormat')],
        ]}
        value={tab}
        onPick={setTab}
      >
        {rules.map((rule) => (
          <Check
            key={rule}
            label={t(LABELS[rule])}
            checked={prefs[rule]}
            onChange={(on) => setPrefs((p) => ({ ...p, [rule]: on }))}
          />
        ))}
        {tab === 'correct' && (
          <>
            <div
              className="dlg-two-col"
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || !canAdd) return
                e.preventDefault()
                e.stopPropagation()
                add()
              }}
            >
              <label>
                {t('appAcReplaceLabel')}
                <input
                  type="text"
                  spellCheck={false}
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </label>
              <label>
                {t('appAcWithLabel')}
                <input
                  type="text"
                  spellCheck={false}
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                />
              </label>
              <button type="button" disabled={!canAdd} onClick={add}>
                {t('appAcAdd')}
              </button>
              <button
                type="button"
                disabled={!known}
                onClick={() => setEntries((list) => list.filter((e) => e !== known))}
              >
                {t('appAcDelete')}
              </button>
            </div>
            <div className="dlg-list" role="listbox" aria-label={t('appAcReplaceText')}>
              {entries.map(([f, w]) => (
                <div
                  key={f}
                  role="option"
                  aria-selected={f === from}
                  onClick={() => {
                    setFrom(f)
                    setTo(w)
                  }}
                >
                  <span>{f}</span>
                  <span>{w}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </DialogTabs>
    </DialogCard>
  )
}
