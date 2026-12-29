/** View > Grid settings: snap to grid, its spacing, and what of the grid and the guides is on screen */
import { useState } from 'react'
import { EMU_PER } from '@genoffice/ui/measurement'
import { useI18n } from '../i18n/locale'
import { useMeasurementUnit } from '../measurement-unit'
import { saveDefaultNewGrid, type GridOptions } from '../use-grid-guides'
import { Check, DialogCard, StepField, useLengths } from './dialog-parts'

/** PowerPoint's range for the spacing: a hundredth of an inch to two inches */
const MIN_EMU = 9144
const MAX_EMU = 1828800

/** PowerPoint's list where lengths are in centimeters: so many lines to one, then whole ones */
const PER_CM = [8, 6, 5, 4, 3, 2]
const WHOLE_CM = [1, 2, 3, 4, 5]
export const spacingChoices = [
  ...PER_CM.map((n) => ({ n, per: true, emu: Math.round(EMU_PER.cm / n) })),
  ...WHOLE_CM.map((n) => ({ n, per: false, emu: EMU_PER.cm * n })),
]

export function GridOptionsDialog({
  options,
  onApply,
  onClose,
}: {
  options: GridOptions
  onApply: (options: GridOptions) => void
  onClose: () => void
}) {
  const { t } = useI18n()
  const { show, parse, step } = useLengths()
  const metric = useMeasurementUnit() === 'cm'
  const [next, setNext] = useState(options)
  // The field rounds what it shows: the spacing behind it holds until the text is changed
  const [text, setText] = useState(() => show(options.gridSpacingEmu))
  const exact = text === show(next.gridSpacingEmu) ? next.gridSpacingEmu : parse(text)
  const spacing = exact !== null && exact >= MIN_EMU && exact <= MAX_EMU ? Math.round(exact) : null
  const [kept, setKept] = useState(false)
  const change = (patch: Partial<GridOptions>) => {
    setNext((was) => ({ ...was, ...patch }))
    setKept(false)
  }
  const picked = spacingChoices.find((c) => spacing !== null && Math.abs(c.emu - spacing) <= 1)

  return (
    <DialogCard
      title={t('appGridDlgTitle')}
      className="grid-options-dlg"
      okDisabled={spacing === null}
      onOk={() => spacing !== null && onApply({ ...next, gridSpacingEmu: spacing })}
      onClose={onClose}
      aside={
        <button
          className="modal-action-aside"
          disabled={spacing === null || kept}
          onClick={() => {
            if (spacing === null) return
            saveDefaultNewGrid({ snapToGrid: next.snapToGrid, gridSpacingEmu: spacing })
            setKept(true)
          }}
        >
          {t('appGridDlgSetDefault')}
        </button>
      }
    >
      <Check
        label={t('appGridDlgSnap')}
        checked={next.snapToGrid}
        onChange={(snapToGrid) => change({ snapToGrid })}
      />
      <div className="grid-options-spacing">
        {metric && (
          <label>
            {t('appGridDlgSpacing')}
            <select
              value={picked ? picked.emu : ''}
              onChange={(e) => {
                const emu = Number(e.target.value)
                if (!emu) return
                change({ gridSpacingEmu: emu })
                setText(show(emu))
              }}
            >
              {spacingChoices.map((c) => (
                <option key={c.emu} value={c.emu}>
                  {c.per ? t('appGridDlgPerCm', { n: c.n }) : show(c.emu)}
                </option>
              ))}
              <option value="">{t('appPropsCustom')}</option>
            </select>
          </label>
        )}
        <StepField
          label={metric ? t('appPropsCustom') : t('appGridDlgSpacing')}
          value={text}
          invalid={spacing === null}
          onChange={(typed) => {
            setText(typed)
            setKept(false)
          }}
          step={(dir) => step(text, dir)}
        />
      </div>
      <Check
        label={t('appGridDlgShow')}
        checked={next.showGrid}
        onChange={(showGrid) => change({ showGrid })}
      />
      <Check
        label={t('appGridDlgShowGuides')}
        checked={next.showGuides}
        onChange={(showGuides) => change({ showGuides })}
      />
      <Check
        label={t('appGridDlgShowSmart')}
        checked={next.smartGuides}
        onChange={(smartGuides) => change({ smartGuides })}
      />
    </DialogCard>
  )
}
