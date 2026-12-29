/**
 * How one source picture becomes pages (spec sections 3, 6.2, 6.3, 11): document or book, one
 * or two pages, their order, and finger removal for a book. Changes stay here until [Apply].
 */
import type { ScanSourceSettings } from '@genoffice/mobile-bridge/scan'
import { ChoiceGroup, SwitchRow } from '../../ds'
import { useMobileLocale, type MobileStringKey } from '../../i18n'

export interface ScanBookSourceControlsProps {
  readonly settings: ScanSourceSettings
  readonly disabled: boolean
  readonly onChange: (settings: ScanSourceSettings) => void
}

export function ScanBookSourceControls({
  settings,
  disabled,
  onChange,
}: ScanBookSourceControlsProps) {
  const { t } = useMobileLocale()
  return (
    <div className="scan-book-rows" data-testid="scan-book-source-controls">
      <Pair
        labelKey="scanBookKindLabel"
        value={settings.kind}
        disabled={disabled}
        // Book mode removes fingers by default (spec 5.2). Document mode does not, so an
        // unchanged document still passes through the engine as it is (spec 2-6).
        onChange={(kind) => onChange({ ...settings, kind, finger: kind === 'book' })}
        options={[
          ['document', 'scanBookKindDocument'],
          ['book', 'scanBookKindBook'],
        ]}
        testId="scan-book-kind"
      />
      <Pair
        labelKey="scanBookLayoutLabel"
        value={settings.layout}
        disabled={disabled}
        onChange={(layout) => onChange({ ...settings, layout })}
        options={[
          ['single', 'scanBookLayoutSingle'],
          ['spread', 'scanBookLayoutSpread'],
        ]}
        testId="scan-book-layout"
      />
      {settings.layout === 'spread' && (
        <Pair
          labelKey="scanBookOrderLabel"
          value={settings.order}
          disabled={disabled}
          onChange={(order) => onChange({ ...settings, order })}
          options={[
            ['left-first', 'scanBookOrderLeftFirst'],
            ['right-first', 'scanBookOrderRightFirst'],
          ]}
          testId="scan-book-order"
        />
      )}
      {settings.kind === 'book' && (
        <SwitchRow
          title={t('scanBookFingerTitle')}
          hint={t('scanBookFingerHint')}
          checked={settings.finger}
          disabled={disabled}
          onChange={(finger) => onChange({ ...settings, finger })}
          testId="scan-book-finger-switch"
        />
      )}
    </div>
  )
}

function Pair<T extends string>({
  labelKey,
  value,
  disabled,
  options,
  onChange,
  testId,
}: {
  readonly labelKey: MobileStringKey
  readonly value: T
  readonly disabled: boolean
  readonly options: readonly (readonly [T, MobileStringKey])[]
  readonly onChange: (value: T) => void
  readonly testId: string
}) {
  const { t } = useMobileLocale()
  return (
    <div className="mobile-set-row scan-book-pair">
      <span className="mobile-set-label">{t(labelKey)}</span>
      <ChoiceGroup
        label={t(labelKey)}
        layout="pair"
        value={value}
        onChange={(next) => {
          if (next !== value) onChange(next)
        }}
        options={options.map(([option, optionKey]) => ({
          value: option,
          label: t(optionKey),
          disabled,
          testId: `${testId}-${option}`,
        }))}
        testId={`${testId}-group`}
      />
    </div>
  )
}
