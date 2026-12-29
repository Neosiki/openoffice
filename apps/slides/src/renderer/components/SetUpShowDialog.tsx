/**
 * Slide Show › Set Up Show: how the deck's show runs. Everything PowerPoint has a place for goes
 * into the file; the same time for every slide is this app's own and holds for this session.
 */
import { useState } from 'react'
import { useModalDialog } from './modal-dialog'
import { useI18n } from '../i18n/locale'
import {
  parseIntervalSec,
  SHOW_INTERVAL_MAX_SEC,
  SHOW_INTERVAL_MIN_SEC,
  type ShowSetup,
} from '../show-auto-advance'
import { parseSlideRange } from '../show-setup'
import type { CustomShow } from '../slideshow-utils'
import { ColorWell } from './ColorWell'

type Which = 'all' | 'range' | 'custom'
type Advance = 'manual' | 'timings' | 'every'

/** What the dialog's fields say; the texts are as typed */
export interface ShowSetupForm {
  setup: ShowSetup
  which: Which
  from: string
  to: string
  show: string
  advance: Advance
  seconds: string
}

/** Dialog state → the setup to apply, or null while a field it needs is not valid */
export function setupFromDialog(form: ShowSetupForm, slideCount: number): ShowSetup | null {
  const { setup, which, advance } = form
  const range = which === 'range' ? parseSlideRange(form.from, form.to, slideCount) : null
  const everySec = advance === 'every' ? parseIntervalSec(form.seconds) : null
  if (which === 'range' && !range) return null
  if (advance === 'every' && everySec == null) return null
  return {
    ...setup,
    range,
    customShow: which === 'custom' ? Number(form.show) : null,
    // the file knows only of these two: a time for every slide leaves it as it was
    useTimings: advance === 'every' ? setup.useTimings : advance === 'timings',
    everySec,
  }
}

const DEFAULT_SECONDS = '20'

export function SetUpShowDialog({
  initial,
  slideCount,
  customShows,
  onApply,
  onClose,
}: {
  initial: ShowSetup
  slideCount: number
  /** The deck's custom shows; the ones the file has carry a number */
  customShows: readonly CustomShow[]
  onApply: (setup: ShowSetup) => void
  onClose: () => void
}) {
  const { titleId, dialogProps } = useModalDialog(onClose)
  const { t } = useI18n()
  const stored = customShows.filter((s) => /^\d+$/.test(s.id))
  const [form, setForm] = useState<ShowSetupForm>(() => {
    const named = stored.find((s) => s.id === String(initial.customShow))
    return {
      setup: initial,
      which: named ? 'custom' : initial.range ? 'range' : 'all',
      from: String(initial.range?.start ?? 1),
      to: String(initial.range?.end ?? slideCount),
      show: named?.id ?? stored[0]?.id ?? '',
      advance: initial.everySec != null ? 'every' : initial.useTimings ? 'timings' : 'manual',
      seconds: String(initial.everySec ?? DEFAULT_SECONDS),
    }
  })
  const patch = (next: Partial<ShowSetupForm>) => setForm((f) => ({ ...f, ...next }))
  const set = (next: Partial<ShowSetup>) =>
    setForm((f) => ({ ...f, setup: { ...f.setup, ...next } }))
  const { setup, which, advance } = form
  const result = setupFromDialog(form, slideCount)
  const rangeBad = which === 'range' && !parseSlideRange(form.from, form.to, slideCount)
  const secondsBad = advance === 'every' && parseIntervalSec(form.seconds) == null
  const kiosk = setup.type === 'kiosk'
  const apply = () => {
    if (result) onApply(result)
  }

  const check = (label: string, on: boolean, change: (on: boolean) => void, locked = false) => (
    <label className="dlg-check">
      <input
        type="checkbox"
        checked={on}
        disabled={locked}
        onChange={(e) => change(e.target.checked)}
      />
      {label}
    </label>
  )
  const radio = (name: string, label: string, on: boolean, pick: () => void, disabled = false) => (
    <label className="dlg-radio">
      <input type="radio" name={name} checked={on} disabled={disabled} onChange={pick} />
      {label}
    </label>
  )
  const number = (label: string, value: string, change: (v: string) => void) => (
    <input
      type="text"
      inputMode="numeric"
      aria-label={label}
      value={value}
      aria-invalid={rangeBad}
      onFocus={() => patch({ which: 'range' })}
      onChange={(e) => change(e.target.value)}
      onKeyDown={(e) => e.key === 'Enter' && apply()}
    />
  )
  const color = (label: string, key: 'penColor' | 'laserColor') => (
    <div className="sus-color">
      <span>{label}</span>
      <ColorWell
        label={label}
        value={`#${setup[key] ?? 'FF0000'}`}
        disabled={setup.type !== 'speaker'}
        onPick={(hex) => set({ [key]: hex.replace('#', '').toUpperCase() })}
      />
    </div>
  )

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal sus-dlg" {...dialogProps} onClick={(e) => e.stopPropagation()}>
        <h2 id={titleId}>{t('ribbonSetUpShow')}</h2>
        <div className="sus-columns">
          <div>
            <fieldset>
              <legend>{t('ribbonSetupShowType')}</legend>
              {(
                [
                  ['speaker', 'ribbonSetupShowSpeaker'],
                  ['window', 'ribbonSetupShowWindow'],
                  ['kiosk', 'ribbonSetupShowKiosk'],
                ] as const
              ).map(([type, key]) => (
                <div key={type}>
                  {radio('sus-type', t(key), setup.type === type, () => set({ type }))}
                </div>
              ))}
            </fieldset>
            <fieldset>
              <legend>{t('ribbonSetupShowOptions')}</legend>
              {/* a kiosk show always loops */}
              {check(t('ribbonDlgShowLoop'), setup.loop || kiosk, (loop) => set({ loop }), kiosk)}
              {check(t('ribbonSetupShowNoNarration'), !setup.showNarration, (off) =>
                set({ showNarration: !off }),
              )}
              {check(t('ribbonSetupShowNoAnimation'), !setup.showAnimation, (off) =>
                set({ showAnimation: !off }),
              )}
              {color(t('paneShowMenuPenColor'), 'penColor')}
              {color(t('paneShowMenuLaserColor'), 'laserColor')}
            </fieldset>
          </div>
          <div>
            <fieldset>
              <legend>{t('ribbonSetupShowSlides')}</legend>
              {radio('sus-slides', t('ribbonSetupShowAll'), which === 'all', () =>
                patch({ which: 'all' }),
              )}
              <div className="sus-row">
                {radio('sus-slides', t('ribbonSetupShowFrom'), which === 'range', () =>
                  patch({ which: 'range' }),
                )}
                {number(t('ribbonSetupShowFrom'), form.from, (from) => patch({ from }))}
                <span>{t('ribbonSetupShowTo')}</span>
                {number(t('ribbonSetupShowTo'), form.to, (to) => patch({ to }))}
              </div>
              <div className="sus-row">
                {radio(
                  'sus-slides',
                  t('ribbonSetupShowCustom'),
                  which === 'custom',
                  () => patch({ which: 'custom' }),
                  !stored.length,
                )}
                {stored.length > 0 && (
                  <select
                    aria-label={t('ribbonSetupShowCustom')}
                    value={form.show}
                    onChange={(e) => patch({ show: e.target.value, which: 'custom' })}
                  >
                    {stored.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </fieldset>
            <fieldset>
              <legend>{t('ribbonDlgShowAdvance')}</legend>
              {radio('sus-advance', t('ribbonDlgShowManual'), advance === 'manual', () =>
                patch({ advance: 'manual' }),
              )}
              {radio('sus-advance', t('ribbonDlgShowTimings'), advance === 'timings', () =>
                patch({ advance: 'timings' }),
              )}
              {advance === 'timings' && (
                <p className="modal-note sus-indent">{t('ribbonDlgShowTimingsNote')}</p>
              )}
              {radio('sus-advance', t('ribbonDlgShowEvery'), advance === 'every', () =>
                patch({ advance: 'every' }),
              )}
              {advance === 'every' && (
                <div className="sus-indent">
                  <label className="sus-seconds">
                    {t('ribbonDlgShowSeconds', {
                      min: SHOW_INTERVAL_MIN_SEC,
                      max: SHOW_INTERVAL_MAX_SEC,
                    })}
                    <input
                      type="number"
                      min={SHOW_INTERVAL_MIN_SEC}
                      max={SHOW_INTERVAL_MAX_SEC}
                      step={1}
                      value={form.seconds}
                      autoFocus
                      aria-invalid={secondsBad}
                      onChange={(e) => patch({ seconds: e.target.value })}
                      onKeyDown={(e) => e.key === 'Enter' && apply()}
                    />
                  </label>
                  <p className="modal-note">{t('ribbonDlgShowSessionNote')}</p>
                </div>
              )}
            </fieldset>
          </div>
        </div>
        <div className="modal-actions">
          <button onClick={onClose}>{t('ribbonCancel')}</button>
          <button className="primary" disabled={!result} onClick={apply}>
            {t('ribbonOk')}
          </button>
        </div>
      </div>
    </div>
  )
}
