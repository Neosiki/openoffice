// The small window of [가]: larger and smaller letters, with the text itself in view behind it.
import { htmlLang, type Lang } from '@genoffice/i18n'
import { Sheet } from '../../../../components/Sheet'
import { Stepper } from '../../../../ds'
import type { MobileStringKey } from '../../../../i18n/strings'
import { setTextSizeStep, TEXT_SIZES, useTextSizeStep } from './textSize'

export function TextSizeSheet({
  open,
  lang,
  t,
  onClose,
}: {
  readonly open: boolean
  readonly lang: Lang
  readonly t: (key: MobileStringKey) => string
  readonly onClose: () => void
}) {
  const step = useTextSizeStep()
  const percent = new Intl.NumberFormat(htmlLang(lang), { style: 'percent' })
  return (
    <Sheet
      open={open}
      title={t('pdfTextSize')}
      closeLabel={t('homeCreateClose')}
      onClose={onClose}
      modal={false}
      initialDetent="auto"
      testId="pdf-text-size"
    >
      <div className="m-pdf-flow-size">
        <Stepper
          label={t('pdfTextSize')}
          value={step}
          min={0}
          max={TEXT_SIZES.length - 1}
          onChange={setTextSizeStep}
          decreaseLabel={t('pdfTextSizeDown')}
          increaseLabel={t('pdfTextSizeUp')}
          formatValue={(at) => percent.format(TEXT_SIZES[at]!)}
          testId="pdf-text-size-stepper"
        />
      </div>
    </Sheet>
  )
}
