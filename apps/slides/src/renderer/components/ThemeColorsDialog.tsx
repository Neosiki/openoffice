/** Design > Colors > Customize Colors: a set of theme colors of one's own, seen on a small slide. */
import { useState } from 'react'
import { ColorPickerThemeContext } from '@genoffice/ui'
import { useI18n, type StringKey } from '../i18n/locale'
import { SCHEME_SLOTS, type SchemeSlot, type ThemeScheme } from '../theme-schemes'
import { ColorWell } from './ColorWell'
import { DialogCard } from './dialog-parts'

const LABELS: Record<SchemeSlot, { key: StringKey; n?: number }> = {
  dk1: { key: 'ribbonTcDark', n: 1 },
  lt1: { key: 'ribbonTcLight', n: 1 },
  dk2: { key: 'ribbonTcDark', n: 2 },
  lt2: { key: 'ribbonTcLight', n: 2 },
  accent1: { key: 'ribbonTcAccent', n: 1 },
  accent2: { key: 'ribbonTcAccent', n: 2 },
  accent3: { key: 'ribbonTcAccent', n: 3 },
  accent4: { key: 'ribbonTcAccent', n: 4 },
  accent5: { key: 'ribbonTcAccent', n: 5 },
  accent6: { key: 'ribbonTcAccent', n: 6 },
  hlink: { key: 'ribbonTcLink' },
  folHlink: { key: 'ribbonTcFollowed' },
}

/** A slide in the two pairs of ground and text, with the accents as bars */
function Sample({ colors }: { colors: Record<string, string> }) {
  const color = (slot: SchemeSlot) => `#${colors[slot]}`
  const page = (ground: SchemeSlot, text: SchemeSlot) => (
    <div className="tc-page" style={{ background: color(ground), color: color(text) }}>
      <span className="tc-page-text">Aa</span>
      <span className="tc-page-links">
        <u style={{ color: color('hlink') }}>Aa</u> <u style={{ color: color('folHlink') }}>Aa</u>
      </span>
      <span className="tc-page-bars">
        {SCHEME_SLOTS.slice(4, 10).map((slot, i) => (
          <i
            key={slot}
            style={{ background: color(slot), height: `${40 + ((i * 5) % 6) * 11}%` }}
          />
        ))}
      </span>
    </div>
  )
  return (
    <div className="tc-sample" aria-hidden="true">
      {page('lt1', 'dk1')}
      {page('dk2', 'lt1')}
    </div>
  )
}

export function ThemeColorsDialog({
  from,
  name: suggested,
  onSave,
  onClose,
}: {
  from: ThemeScheme
  /** what the set is called unless the user says otherwise */
  name: string
  onSave: (made: ThemeScheme) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const [colors, setColors] = useState(from.colors)
  const [name, setName] = useState(suggested)
  return (
    <DialogCard
      title={t('ribbonTcTitle')}
      className="theme-colors-dlg"
      ok={t('ribbonTcSave')}
      okDisabled={!name.trim()}
      onOk={() => onSave({ name: name.trim(), colors })}
      onClose={onClose}
      aside={
        <button type="button" onClick={() => setColors(from.colors)}>
          {t('ribbonTcReset')}
        </button>
      }
    >
      {/* the colors being changed are not among those to pick from */}
      <ColorPickerThemeContext.Provider value={null}>
        <div className="tc-body">
          <div className="tc-slots">
            {SCHEME_SLOTS.map((slot) => {
              const { key, n } = LABELS[slot]
              const label = t(key, n === undefined ? undefined : { n })
              return (
                <div key={slot} className="tc-slot">
                  <span>{label}</span>
                  <ColorWell
                    value={`#${colors[slot]}`}
                    label={label}
                    onPick={(hex) =>
                      setColors((was) => ({ ...was, [slot]: hex.slice(1).toUpperCase() }))
                    }
                  />
                </div>
              )
            })}
          </div>
          <Sample colors={colors} />
        </div>
      </ColorPickerThemeContext.Provider>
      <label className="tc-name">
        {t('ribbonTcName')}
        <input type="text" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
      </label>
    </DialogCard>
  )
}
