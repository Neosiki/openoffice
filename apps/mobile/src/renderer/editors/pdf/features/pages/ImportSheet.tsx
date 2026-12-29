// Taking pages from another PDF (spec 3.9): where they go, then the confirmation that
// the edits so far are saved first and the pages land in the file at once (PC
// Import pages). Cancel changes nothing.
import { Button, ChoiceGroup, InlineNotice, SwitchRow } from '../../../../ds'
import type { Params } from '@genoffice/i18n'
import { Sheet } from '../../../../components/Sheet'
import type { MobileStringKey } from '../../../../i18n/strings'
import { resolveScanOcrSwitchState } from '../../../../tools/scan/scanOcrSwitch'
import type { ScanInsertReadyPayload } from '../../../../tools/scan/scanInsertTypes'
import type { ImportPlace } from './pageOps'

export interface ImportDraft {
  readonly kind?: 'pdf' | 'scan'
  readonly other?: Uint8Array
  readonly scan?: ScanInsertReadyPayload
  readonly pageCount: number
  /** Why the scanned pages could not be made ready; they are still here for another try. */
  readonly problem?: MobileStringKey
  readonly place: ImportPlace
  /** The last picked page and its visible number, offered as "after page N". */
  readonly anchor: { readonly page: number; readonly number: number } | null
}

const samePlace = (a: ImportPlace, b: ImportPlace) =>
  a.kind === b.kind && (a.kind !== 'after' || (b.kind === 'after' && a.page === b.page))

export function ImportSheet({
  draft,
  t,
  busy = false,
  onPlace,
  onScanOcr,
  onConfirm,
  onCancel,
}: {
  readonly draft: ImportDraft | null
  readonly t: (key: MobileStringKey, params?: Params) => string
  readonly busy?: boolean
  readonly onPlace: (place: ImportPlace) => void
  /** Text recognition of the scanned pages. */
  readonly onScanOcr?: (enabled: boolean) => void
  readonly onConfirm: () => void
  readonly onCancel: () => void
}) {
  const isScan = draft?.kind === 'scan'
  const places: { readonly place: ImportPlace; readonly label: string; readonly id: string }[] =
    draft
      ? [
          { place: { kind: 'front' }, label: t('pdfPagesImportFront'), id: 'front' },
          ...(draft.anchor
            ? [
                {
                  place: { kind: 'after', page: draft.anchor.page } as const,
                  label: t('pdfPagesImportAfter', { n: draft.anchor.number }),
                  id: 'after',
                },
              ]
            : []),
          { place: { kind: 'end' }, label: t('pdfPagesImportEnd'), id: 'end' },
        ]
      : []
  const ocr = draft?.scan
    ? resolveScanOcrSwitchState({
        format: 'pdf',
        ocrEnabled: draft.scan.ocrEnabled,
        ocrAllowed: draft.scan.ocrAllowed,
        ios15LatinOnly: draft.scan.ios15LatinOnly ?? false,
        mlKitBypassed: draft.scan.mlKitBypassed ?? false,
        insertMode: true,
      })
    : null
  return (
    <Sheet
      open={draft !== null}
      title={t(isScan ? 'scanInsertNext' : 'pdfPagesImportTitle')}
      closeLabel={t('cancel')}
      onClose={onCancel}
      initialDetent={isScan ? 'auto' : undefined}
      testId="pdf-pages-import-sheet"
    >
      {draft ? (
        <div className={isScan ? 'mobile-choice-sheet m-pdf-scan-place' : 'mobile-choice-sheet'}>
          <p className="m-pdf-edit-hint">
            {isScan && draft.pageCount === 1
              ? t('scanInsertSheetCountOne')
              : t(isScan ? 'scanInsertSheetCount' : 'pdfPagesImportCount', {
                  n: draft.pageCount,
                })}
          </p>
          <div className="m-pdf-edit-choices">
            <ChoiceGroup
              label={t('pdfPagesImportPlace')}
              tiles={isScan ? 'thirds' : 'normal'}
              value={places.find((item) => samePlace(item.place, draft.place))?.id ?? null}
              onChange={(id) => {
                const choice = places.find((item) => item.id === id)
                if (choice) onPlace(choice.place)
              }}
              options={places.map(({ id, label }) => ({
                value: id,
                label,
                testId: `pdf-pages-import-${id}`,
              }))}
            />
          </div>
          {ocr && (
            <div className="mobile-set-card">
              <SwitchRow
                title={t('scanOcrTitle')}
                hint={t(ocr.hintKey)}
                checked={ocr.checked}
                disabled={ocr.disabled || busy}
                onChange={(enabled) => onScanOcr?.(enabled)}
                testId="scan-ocr-switch"
              />
            </div>
          )}
          {isScan && (
            <p className="m-pdf-edit-hint" data-testid="scan-insert-page-size-hint">
              {t('scanInsertPageSizeHint')}
            </p>
          )}
          <p className="m-pdf-edit-hint" data-testid="pdf-pages-import-notice">
            {t('pdfPagesImportConfirmHint')}
          </p>
          {draft.problem && (
            <InlineNotice
              tone="warning"
              message={t(draft.problem)}
              testId="pdf-pages-import-problem"
            />
          )}
          <div className="mobile-row-actions">
            <Button
              type="button"
              variant="secondary"
              wide={isScan}
              disabled={busy}
              onClick={onCancel}
              data-testid="pdf-pages-import-cancel"
            >
              {t('cancel')}
            </Button>
            <Button
              type="button"
              variant="primary"
              wide={isScan}
              disabled={busy}
              onClick={onConfirm}
              data-testid="pdf-pages-import-confirm"
            >
              {t('pdfPagesImportConfirm')}
            </Button>
          </div>
        </div>
      ) : null}
    </Sheet>
  )
}
