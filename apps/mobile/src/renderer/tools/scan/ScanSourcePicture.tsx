/** Reads the untouched original of a page for the tools that work on it. */
import { bytesToBase64 } from '@genoffice/mobile-bridge/pdf-tools'
import type { ScanDraftSourceImage } from '@genoffice/mobile-bridge/scan'
import { useEffect, useState, type ReactNode } from 'react'
import { ScanWarningIcon } from '../../components/icons/scanReview'
import { Button, EmptyState, Spinner, iconPx } from '../../ds'
import { useMobileLocale } from '../../i18n'

export interface SourcePicture {
  readonly url: string
  readonly width: number
  readonly height: number
}

/** An address for picture bytes; `revoke` frees it when it was made for them. */
export function pictureUrl(
  bytes: Uint8Array,
  mime: string,
): { readonly url: string; readonly revoke?: () => void } {
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const copy = new Uint8Array(bytes.byteLength)
    copy.set(bytes)
    const url = URL.createObjectURL(new Blob([copy], { type: mime }))
    return { url, revoke: () => URL.revokeObjectURL(url) }
  }
  return { url: `data:${mime};base64,${bytesToBase64(bytes)}` }
}

export function ScanSourcePicture({
  sourceId,
  loadSourceImage,
  label,
  onClose,
  children,
}: {
  readonly sourceId: string
  readonly loadSourceImage: (sourceId: string) => Promise<ScanDraftSourceImage>
  /** What is loading, spoken. */
  readonly label: string
  readonly onClose: () => void
  readonly children: (picture: SourcePicture) => ReactNode
}) {
  const { t } = useMobileLocale()
  const [picture, setPicture] = useState<SourcePicture | 'failed' | null>(null)

  useEffect(() => {
    let gone = false
    let revoke: (() => void) | undefined
    setPicture(null)
    loadSourceImage(sourceId).then(
      (image) => {
        if (gone) return
        const made = pictureUrl(image.bytes, image.mime)
        revoke = made.revoke
        setPicture({ url: made.url, width: image.width, height: image.height })
      },
      () => {
        if (!gone) setPicture('failed')
      },
    )
    return () => {
      gone = true
      revoke?.()
    }
  }, [loadSourceImage, sourceId])

  if (picture === null) {
    return (
      <div className="scan-editor-loading">
        <Spinner label={label} />
      </div>
    )
  }
  if (picture === 'failed') {
    return (
      <div className="scan-editor-loading" data-testid="scan-source-failed">
        <EmptyState
          plain
          icon={<ScanWarningIcon size={iconPx('xl')} />}
          title={t('scanSourceReadFailed')}
          action={
            <Button onClick={onClose} data-testid="scan-source-failed-close">
              {t('scanClose')}
            </Button>
          }
        />
      </div>
    )
  }
  return children(picture)
}
