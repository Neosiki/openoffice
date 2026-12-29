/** The [Create file] screen: what the file will be, then the button that makes it. */
import { Button, StickyActions } from '../../ds'
import { useMobileLocale, type MobileStringKey } from '../../i18n'
import { ProblemNote } from '../flow/ProblemNote'
import { ScanOutputOptions, type ScanOutputOptionsProps } from './ScanOutputOptions'
import { ScanBar, ScanScreen, pageCountText } from './ScanScreen'
import './scan-output.css'

export interface ScanOutputStepProps extends ScanOutputOptionsProps {
  /** Why the last try made no file. */
  readonly errorKey: MobileStringKey | null
  readonly onBack: () => void
  readonly onCreate: () => void
}

export function ScanOutputStep({ errorKey, onBack, onCreate, ...options }: ScanOutputStepProps) {
  const { t } = useMobileLocale()
  const readable = options.pages.filter((p) => !p.damaged).length
  return (
    <ScanScreen
      testId="scan-output-step"
      bar={
        <ScanBar title={t('scanMakeFile')} subtitle={pageCountText(t, readable)} onBack={onBack} />
      }
      foot={
        <>
          {errorKey && (
            <div className="scan-output-error" role="alert" data-testid="scan-review-error">
              <ProblemNote>{t(errorKey)}</ProblemNote>
            </div>
          )}
          <StickyActions testId="scan-output-actions">
            <Button
              variant="primary"
              wide
              disabled={options.busy || readable === 0}
              onClick={onCreate}
              data-testid="scan-review-create"
            >
              {t('scanCreate')}
            </Button>
          </StickyActions>
        </>
      }
    >
      <div className="scan-output">
        <ScanOutputOptions {...options} />
      </div>
    </ScanScreen>
  )
}
