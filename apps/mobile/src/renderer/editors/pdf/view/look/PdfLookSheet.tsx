// [⋯] → Reading → View options: how the pages of every PDF are looked at on this device. A choice
// shows at once behind the sheet, which stays for the next one.
import type { ReactNode } from 'react'
import { Sheet } from '../../../../components/Sheet'
import { ChoiceGroup, iconPx, type ChoiceGroupProps } from '../../../../ds'
import type { MobileStringKey } from '../../../../i18n/strings'
import './look.css'
import './paper.css'
import {
  IconLookAcross,
  IconLookCover,
  IconLookDown,
  IconLookOne,
  IconLookText,
  IconLookTwo,
} from './icons'
import { setPdfLook, type PdfLook, type PdfPaperColor } from './lookPrefs'

type LookKey = keyof PdfLook

export function PdfLookSheet({
  open,
  look,
  t,
  onClose,
}: {
  readonly open: boolean
  readonly look: PdfLook
  readonly t: (key: MobileStringKey) => string
  readonly onClose: () => void
}) {
  const size = iconPx('l')
  const sample = (paper: PdfPaperColor) => (
    <span className="m-pdf-look-paper" data-paper={paper} aria-hidden="true">
      {t('pdfLookSample')}
    </span>
  )
  const group = <K extends LookKey>(
    key: K,
    title: MobileStringKey,
    tiles: ChoiceGroupProps<string>['tiles'],
    choices: readonly (readonly [PdfLook[K], MobileStringKey, ReactNode])[],
  ) => (
    <section className="m-pdf-look-group">
      <h3 className="m-pdf-look-title">{t(title)}</h3>
      <ChoiceGroup<PdfLook[K]>
        label={t(title)}
        tiles={tiles}
        value={look[key]}
        onChange={(value) => setPdfLook({ [key]: value })}
        options={choices.map(([value, label, icon]) => ({
          value,
          label: t(label),
          icon,
          testId: `pdf-look-${key}-${value}`,
        }))}
      />
    </section>
  )

  return (
    <Sheet
      open={open}
      title={t('pdfLookTitle')}
      closeLabel={t('readersClose')}
      onClose={onClose}
      initialDetent="auto"
      testId="pdf-look-sheet"
    >
      <div className="m-pdf-look">
        {group('view', 'pdfLookView', 'narrow', [
          ['pages', 'pdfLookPages', <IconLookOne size={size} />],
          ['text', 'pdfLookText', <IconLookText size={size} />],
        ])}
        {/* the text alone has no pages to put side by side */}
        {look.view === 'pages' &&
          group('spread', 'pdfLookSpread', 'thirds', [
            ['one', 'pdfLookOne', <IconLookOne size={size} />],
            ['two', 'pdfLookTwo', <IconLookTwo size={size} />],
            ['cover', 'pdfLookCover', <IconLookCover size={size} />],
          ])}
        {look.view === 'pages' &&
          group('flow', 'pdfLookFlow', 'narrow', [
            ['down', 'pdfLookDown', <IconLookDown size={size} />],
            ['across', 'pdfLookAcross', <IconLookAcross size={size} />],
          ])}
        {group('paper', 'pdfLookPaper', 'thirds', [
          ['white', 'pdfLookWhite', sample('white')],
          ['cream', 'pdfLookCream', sample('cream')],
          ['dark', 'pdfLookDark', sample('dark')],
        ])}
      </div>
    </Sheet>
  )
}
