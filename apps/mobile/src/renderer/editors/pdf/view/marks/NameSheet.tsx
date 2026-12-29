// Asks for one name: of a bookmark or of an entry of the contents.
import { useEffect, useState } from 'react'
import { Sheet } from '../../../../components/Sheet'
import { Button } from '../../../../ds'
import type { MobileStringKey } from '../../../../i18n/strings'

export interface NameQuestion {
  readonly title: string
  readonly name: string
  readonly onName: (name: string) => void
}

export function NameSheet({
  question,
  t,
  onClose,
}: {
  readonly question: NameQuestion | null
  readonly t: (key: MobileStringKey) => string
  readonly onClose: () => void
}) {
  const [name, setName] = useState('')
  useEffect(() => {
    if (question) setName(question.name)
  }, [question])
  const trimmed = name.trim()
  return (
    <Sheet
      open={question !== null}
      title={question?.title ?? ''}
      closeLabel={t('cancel')}
      onClose={onClose}
      initialDetent="auto"
      testId="pdf-marks-name-sheet"
    >
      <form
        className="m-pdf-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (trimmed === '') return
          onClose()
          question?.onName(trimmed)
        }}
      >
        <label className="m-pdf-field">
          <span>{t('pdfMarksName')}</span>
          <input
            className="mobile-input"
            type="text"
            dir="auto"
            value={name}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setName(e.target.value)}
            data-testid="pdf-marks-name"
          />
        </label>
        <div className="mobile-row-actions">
          <Button
            type="submit"
            variant="primary"
            disabled={trimmed === ''}
            data-testid="pdf-marks-name-ok"
          >
            {t('save')}
          </Button>
        </div>
      </form>
    </Sheet>
  )
}
