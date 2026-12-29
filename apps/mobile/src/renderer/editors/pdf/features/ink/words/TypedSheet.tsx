// "Turn into text": what the picked handwriting says, to be corrected, and what becomes of it.
import './words.css'
import { useEffect, useState } from 'react'
import { Sheet } from '../../../../../components/Sheet'
import { Button, LinearProgress } from '../../../../../ds'
import type { PdfFeatureContext } from '../../../edit/types'

export interface TypedSheetProps {
  readonly open: boolean
  /** What was read; null while it is being read. */
  readonly text: string | null
  /** Why it could not be read, or not be made a text box */
  readonly problem: string | null
  readonly t: PdfFeatureContext['t']
  readonly onBox: (text: string) => void
  readonly onCopy: (text: string) => void
  readonly onClose: () => void
}

export function TypedSheet({ open, text, problem, t, onBox, onCopy, onClose }: TypedSheetProps) {
  const [value, setValue] = useState('')
  useEffect(() => setValue(text ?? ''), [text, open])
  const empty = value.trim() === ''
  return (
    <Sheet
      open={open}
      title={t('pdfWordsTurn')}
      closeLabel={t('pdfOcrClose')}
      onClose={onClose}
      initialDetent="auto"
      testId="pdf-words-typed"
    >
      <div className="m-pdf-words">
        {text === null && !problem ? (
          <LinearProgress label={t('pdfWordsReading')} />
        ) : (
          <textarea
            className="mobile-input m-pdf-words-input"
            rows={3}
            dir="auto"
            aria-label={t('pdfWordsTurn')}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            data-testid="pdf-words-text"
          />
        )}
        {problem ? (
          <p className="m-pdf-words-problem" role="alert">
            {problem}
          </p>
        ) : (
          <p className="m-pdf-words-note">
            {t(text !== null && text.trim() === '' ? 'pdfWordsNothing' : 'pdfWordsCorrect')}
          </p>
        )}
        <Button
          variant="primary"
          wide
          disabled={empty}
          onClick={() => onBox(value)}
          data-testid="pdf-words-box"
        >
          {t('pdfWordsBox')}
        </Button>
        <Button
          variant="ghost"
          wide
          disabled={empty}
          onClick={() => onCopy(value)}
          data-testid="pdf-words-copy"
        >
          {t('pdfWordsCopy')}
        </Button>
      </div>
    </Sheet>
  )
}
