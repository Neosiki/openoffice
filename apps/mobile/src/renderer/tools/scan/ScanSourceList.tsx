/**
 * The ways to get pages: the document scanner, the book camera and photos. The scan home,
 * "Scan to insert" and the [Add pages] sheet show the same rows.
 */
import { ScanDocumentIcon, ScanPhotoIcon } from '../../components/icons/scan'
import { ScanBookIcon } from '../../components/icons/scanReview'
import { ListRow, iconPx } from '../../ds'
import { useMobileLocale } from '../../i18n'
import { ScanRowChevron } from './ScanScreen'

export interface ScanSourceListProps {
  /** A way that cannot be used is left out by its caller. */
  readonly onDocument?: () => void
  readonly onBook?: () => void
  readonly onPhotos: () => void
  readonly busy?: boolean
  /** Inside a sheet: no frame of its own. */
  readonly plain?: boolean
  readonly testIds?: { readonly doc: string; readonly book: string; readonly photos: string }
}

const HOME_TEST_IDS = { doc: 'scan-home-doc', book: 'scan-home-book', photos: 'scan-home-photos' }

export function ScanSourceList({
  onDocument,
  onBook,
  onPhotos,
  busy = false,
  plain = false,
  testIds = HOME_TEST_IDS,
}: ScanSourceListProps) {
  const { t } = useMobileLocale()
  return (
    <div className={plain ? 'scan-list scan-list-plain' : 'scan-list'}>
      {onDocument && (
        <ListRow
          leading={<ScanDocumentIcon size={iconPx('l')} />}
          title={t('scanHomeActionDocument')}
          subtitle={t('scanHomeActionDocumentDesc')}
          trailing={<ScanRowChevron />}
          disabled={busy}
          onPress={onDocument}
          testId={testIds.doc}
        />
      )}
      {onBook && (
        <ListRow
          leading={<ScanBookIcon size={iconPx('l')} />}
          title={t('scanHomeActionBook')}
          subtitle={t('scanHomeActionBookDesc')}
          trailing={<ScanRowChevron />}
          disabled={busy}
          onPress={onBook}
          testId={testIds.book}
        />
      )}
      <ListRow
        leading={<ScanPhotoIcon size={iconPx('l')} />}
        title={t('scanHomeActionPhotos')}
        subtitle={t('scanHomeActionPhotosDesc')}
        trailing={<ScanRowChevron />}
        disabled={busy}
        onPress={onPhotos}
        testId={testIds.photos}
      />
    </div>
  )
}
