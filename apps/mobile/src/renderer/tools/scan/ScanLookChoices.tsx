/** The four looks, each with a small sample; the samples are fixed pictures, not this page. */
import type { ScanLook } from '@genoffice/mobile-bridge/scan'
import { ChoiceGroup } from '../../ds'
import { useMobileLocale, type MobileStringKey } from '../../i18n'

const LOOKS: readonly { readonly value: ScanLook; readonly labelKey: MobileStringKey }[] = [
  { value: 'original', labelKey: 'scanLookOriginal' },
  { value: 'clear', labelKey: 'scanLookClear' },
  { value: 'gray', labelKey: 'scanLookGray' },
  { value: 'bw', labelKey: 'scanLookBw' },
]

export function ScanLookChoices({
  value,
  disabled,
  onChange,
  testId,
  optionTestId,
}: {
  readonly value: ScanLook | null
  readonly disabled: boolean
  readonly onChange: (look: ScanLook) => void
  readonly testId: string
  /** Start of the test id of each choice. */
  readonly optionTestId: string
}) {
  const { t } = useMobileLocale()
  return (
    <div className="scan-looks">
      <ChoiceGroup
        label={t('scanEditorTabLook')}
        tiles="quarters"
        activation="manual"
        value={value}
        onChange={onChange}
        options={LOOKS.map((look) => ({
          value: look.value,
          label: <span>{t(look.labelKey)}</span>,
          icon: (
            <span className="scan-look-sample" data-look={look.value} aria-hidden="true">
              <i />
              <i />
              <i />
              <b />
            </span>
          ),
          disabled,
          testId: `${optionTestId}-${look.value}`,
        }))}
        testId={testId}
      />
    </div>
  )
}
