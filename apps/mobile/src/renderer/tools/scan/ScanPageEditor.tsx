/**
 * One page in full, with its tools (spec sections 6.1, 6.2, 6.3, 6.4).
 *
 * - Crop on the untouched original with four handles and a loupe
 * - Rotate: 90° clockwise and fine rotation (-45° to +45° in 0.5° steps)
 * - Four looks, also for all pages at once
 * - Book settings of the picture the page comes from
 * - [Reset] to the settings the page started with, and delete
 *
 * Rotate and look take the place of the tool bar until [Done], and stay open while going to
 * another page. Beside the page (840px and wider) there is room for both. Crop and the book
 * settings work on the original, so they take the whole screen.
 */
import type {
  ScanDraftPage,
  ScanDraftSource,
  ScanDraftSourceImage,
  ScanLook,
  ScanPageSettingsPatch,
  ScanRotation90,
  ScanSourceSettings,
} from '@genoffice/mobile-bridge/scan'
import { useEffect, useRef, useState } from 'react'
import { ScanDeleteIcon, ScanRotateIcon } from '../../components/icons/scan'
import {
  ScanBookIcon,
  ScanCropIcon,
  ScanLookIcon,
  ScanResetIcon,
} from '../../components/icons/scanReview'
import { Button, PageIndicator, Spinner, Stepper, iconPx } from '../../ds'
import { useMobileLocale } from '../../i18n'
import { useBackLayer } from '../../shell/backStack'
import { useViewportLayout } from '../../shell/useViewportLayout'
import { ScanBookSettings } from './ScanBookSettings'
import { FULL_FRAME_QUAD, ScanCropOverlay } from './ScanCropOverlay'
import { ScanLookChoices } from './ScanLookChoices'
import { ScanPageFlagExplainBar } from './ScanPageFlagBadge'
import { ScanBar, ScanPictureWait, ScanTools, type ScanTool } from './ScanScreen'
import { ScanSourcePicture } from './ScanSourcePicture'

export type ScanEditorTool = 'crop' | 'rotate' | 'look' | 'book'

const FINE_ROTATION_MIN = -45
const FINE_ROTATION_MAX = 45
const FINE_ROTATION_STEP = 0.5

function nextRotation90(current: ScanRotation90): ScanRotation90 {
  return ((current + 90) % 360) as ScanRotation90
}

function defaultLookFor(source: ScanDraftSource | undefined): ScanLook {
  return source?.settings.kind === 'book' ? 'clear' : 'original'
}

export function isPageAtDefaultSettings(
  page: ScanDraftPage,
  source: ScanDraftSource | undefined,
): boolean {
  return (
    page.settings.quad == null &&
    Math.abs(page.settings.fineRotation) < 0.001 &&
    page.settings.rotation90 === 0 &&
    page.settings.look === defaultLookFor(source)
  )
}

const formatAngle = (deg: number) => `${deg > 0 ? '+' : ''}${deg.toFixed(1)}°`

export interface ScanPageEditorProps {
  readonly page: ScanDraftPage
  readonly source: ScanDraftSource | undefined
  /** All pages of the bundle, for going to the next one. */
  readonly pages: readonly ScanDraftPage[]
  readonly previewUrl: string | null
  /** Fine rotation the preview was made with; it is turned to the wanted one until then. */
  readonly previewAngle: number
  readonly loadingPreview: boolean
  /** `previewUrl` still shows the page as it was before the last change. */
  readonly previewStale: boolean
  readonly busy: boolean
  readonly initialTool?: ScanEditorTool | null
  readonly loadSourceImage: (sourceId: string) => Promise<ScanDraftSourceImage>
  readonly onUpdatePage: (patch: ScanPageSettingsPatch) => Promise<void>
  readonly onUpdateSource?: (sourceId: string, settings: ScanSourceSettings) => Promise<void>
  readonly onApplyLookToAll: (look: ScanLook) => Promise<void>
  readonly onGoToPage: (pageId: string) => void
  /** Asks before it deletes. */
  readonly onDelete: () => void
  readonly onClose: () => void
}

export function ScanPageEditor({
  page,
  source,
  pages,
  previewUrl,
  previewAngle,
  loadingPreview,
  previewStale,
  busy,
  initialTool = null,
  loadSourceImage,
  onUpdatePage,
  onUpdateSource,
  onApplyLookToAll,
  onGoToPage,
  onDelete,
  onClose,
}: ScanPageEditorProps) {
  const { t } = useMobileLocale()
  const { isTablet: besidePage } = useViewportLayout()
  const [tool, setTool] = useState<ScanEditorTool | null>(initialTool)
  const [angle, setAngle] = useState(page.settings.fineRotation)
  const closeTool = () => setTool(null)

  useBackLayer(true, () => (tool ? closeTool() : onClose()))

  const savedAngle = page.settings.fineRotation
  useEffect(() => setAngle(savedAngle), [page.id, savedAngle])

  const index = pages.findIndex((p) => p.id === page.id)
  const number = index + 1
  // A damaged page has nothing to edit.
  const before = pages
    .slice(0, index)
    .reverse()
    .find((p) => !p.damaged)
  const after = pages.slice(index + 1).find((p) => !p.damaged)
  const step = (target: ScanDraftPage | undefined, fallback: number) => ({
    label: t('scanPageLabel', { n: target ? pages.indexOf(target) + 1 : fallback }),
    disabled: !target || busy,
    onPress: () => {
      if (target) onGoToPage(target.id)
    },
  })

  if (tool === 'crop') {
    return (
      <div className="scan-page-editor" data-testid="scan-page-editor">
        <ScanBar title={t('scanEditorTabCrop')} onBack={closeTool} backTestId="scan-editor-back" />
        <div className="scan-editor-whole">
          <ScanSourcePicture
            sourceId={page.sourceId}
            loadSourceImage={loadSourceImage}
            label={t('scanEditorTabCrop')}
            onClose={closeTool}
          >
            {(picture) => (
              <ScanCropOverlay
                key={`${page.id}-${JSON.stringify(page.settings.quad ?? 'full')}`}
                imageUrl={picture.url}
                imageWidth={picture.width}
                imageHeight={picture.height}
                initialQuad={page.settings.quad ?? FULL_FRAME_QUAD}
                disabled={busy}
                onApply={(quad) => void onUpdatePage({ quad }).then(closeTool)}
                onCancel={closeTool}
              />
            )}
          </ScanSourcePicture>
        </div>
      </div>
    )
  }

  if (tool === 'book' && source && onUpdateSource) {
    return (
      <div className="scan-page-editor" data-testid="scan-page-editor">
        <ScanBar title={t('scanBookTabSource')} onBack={closeTool} backTestId="scan-editor-back" />
        <ScanBookSettings
          key={source.id}
          source={source}
          pageNumbers={pages.flatMap((p, i) => (p.sourceId === source.id ? [i + 1] : []))}
          busy={busy}
          loadSourceImage={loadSourceImage}
          onApply={(settings) => onUpdateSource(source.id, settings)}
          onClose={closeTool}
        />
      </div>
    )
  }

  const tools: readonly ScanTool[] = [
    {
      id: 'crop',
      labelKey: 'scanEditorTabCrop',
      icon: <ScanCropIcon size={iconPx('l')} />,
      disabled: busy,
      onPress: () => setTool('crop'),
      testId: 'scan-editor-tab-crop',
    },
    {
      id: 'rotate',
      labelKey: 'scanEditorTabRotate',
      icon: <ScanRotateIcon size={iconPx('l')} />,
      pressed: besidePage ? tool === 'rotate' : undefined,
      onPress: () => setTool('rotate'),
      testId: 'scan-editor-tab-rotate',
    },
    {
      id: 'look',
      labelKey: 'scanEditorTabLook',
      icon: <ScanLookIcon size={iconPx('l')} />,
      pressed: besidePage ? tool === 'look' : undefined,
      onPress: () => setTool('look'),
      testId: 'scan-editor-tab-look',
    },
    ...(source && onUpdateSource
      ? [
          {
            id: 'book',
            labelKey: 'scanBookTabSource' as const,
            icon: <ScanBookIcon size={iconPx('l')} />,
            disabled: busy,
            onPress: () => setTool('book'),
            testId: 'scan-editor-tab-book',
          },
        ]
      : []),
    {
      id: 'delete',
      labelKey: 'scanBatchDelete',
      icon: <ScanDeleteIcon size={iconPx('l')} />,
      danger: true,
      disabled: busy,
      onPress: onDelete,
      testId: 'scan-editor-delete',
    },
  ]

  const tilt = angle - previewAngle

  return (
    <div className="scan-page-editor" data-testid="scan-page-editor">
      <ScanBar title={t('scanEditorHeading')} onBack={onClose} backTestId="scan-editor-back">
        <Button
          variant="ghost"
          icon={<ScanResetIcon size={iconPx('m')} />}
          disabled={busy || isPageAtDefaultSettings(page, source)}
          onClick={() => void onUpdatePage({ reset: true })}
          data-testid="scan-editor-reset"
        >
          {t('scanEditorReset')}
        </Button>
      </ScanBar>

      <div className="scan-editor-body">
        <div className="scan-editor-stage">
          {page.flags.length > 0 && (
            <div className="scan-notice">
              <ScanPageFlagExplainBar flags={page.flags} testId="scan-editor-flag-explanation" />
            </div>
          )}
          <div className="scan-editor-picture">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt={t('scanPageLabel', { n: number })}
                draggable={false}
                style={tilt === 0 ? undefined : { transform: `rotate(${tilt}deg)` }}
                data-testid="scan-editor-preview-img"
              />
            ) : (
              <Spinner label={t('scanPageLabel', { n: number })} />
            )}
            <ScanPictureWait
              active={loadingPreview && previewUrl !== null}
              stale={previewStale}
              label={t('scanPageLabel', { n: number })}
            />
          </div>
          {pages.length > 1 && (
            <PageIndicator
              row="own"
              live
              text={`${number} / ${pages.length}`}
              label={t('scanEditorTitle', { n: number, total: pages.length })}
              previous={{ ...step(before, Math.max(1, number - 1)), testId: 'scan-editor-prev' }}
              next={{
                ...step(after, Math.min(pages.length, number + 1)),
                testId: 'scan-editor-next',
              }}
              testId="scan-editor-position"
            />
          )}
        </div>

        <div className="scan-foot scan-editor-foot" data-testid="scan-editor-panel">
          {(besidePage || tool === null) && (
            <ScanTools label={t('scanEditorHeading')} tools={tools} testId="scan-editor-tools" />
          )}

          {tool === 'rotate' && (
            <div className="scan-panel" data-testid="scan-editor-rotate-controls">
              <div className="scan-rotate-row">
                <Button
                  icon={<ScanRotateIcon size={iconPx('m')} />}
                  disabled={busy}
                  onClick={() =>
                    void onUpdatePage({ rotation90: nextRotation90(page.settings.rotation90) })
                  }
                  data-testid="scan-editor-rotate-90"
                >
                  {t('scanRotatePage')}
                </Button>
                <Stepper
                  label={t('scanFineRotateLabel')}
                  value={angle}
                  min={FINE_ROTATION_MIN}
                  max={FINE_ROTATION_MAX}
                  step={FINE_ROTATION_STEP}
                  disabled={busy}
                  onChange={(fineRotation) => void onUpdatePage({ fineRotation })}
                  decreaseLabel={t('scanFineRotateDecrease')}
                  increaseLabel={t('scanFineRotateIncrease')}
                  formatValue={formatAngle}
                  testId="scan-editor-fine-stepper"
                  decreaseTestId="scan-editor-fine-dec"
                  increaseTestId="scan-editor-fine-inc"
                />
              </div>
              <FineRotationSlider
                label={t('scanFineRotateLabel')}
                value={angle}
                disabled={busy}
                onMove={setAngle}
                onSet={(fineRotation) => {
                  if (fineRotation !== savedAngle) void onUpdatePage({ fineRotation })
                }}
              />
              <div className="scan-panel-end">
                <Button variant="primary" onClick={closeTool} data-testid="scan-editor-done">
                  {t('scanToolDone')}
                </Button>
              </div>
            </div>
          )}

          {tool === 'look' && (
            <div className="scan-panel" data-testid="scan-editor-look-controls">
              <ScanLookChoices
                value={page.settings.look}
                disabled={busy}
                onChange={(look) => void onUpdatePage({ look })}
                testId="scan-editor-look-group"
                optionTestId="scan-look"
              />
              <div className="scan-panel-end">
                {pages.length > 1 && (
                  <Button
                    disabled={busy}
                    onClick={() => void onApplyLookToAll(page.settings.look)}
                    data-testid="scan-editor-apply-look-all"
                  >
                    {t('scanLookApplyAll')}
                  </Button>
                )}
                <Button variant="primary" onClick={closeTool} data-testid="scan-editor-done">
                  {t('scanToolDone')}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** Follows the finger, and sets the angle once when it lets go. */
function FineRotationSlider({
  label,
  value,
  disabled,
  onMove,
  onSet,
}: {
  readonly label: string
  readonly value: number
  readonly disabled: boolean
  readonly onMove: (value: number) => void
  readonly onSet: (value: number) => void
}) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const onSetRef = useRef(onSet)
  onSetRef.current = onSet

  // React's onChange is the browser's `input`; its `change` comes when the value is settled.
  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    const settled = () => onSetRef.current(Number(input.value))
    input.addEventListener('change', settled)
    return () => input.removeEventListener('change', settled)
  }, [])

  return (
    <input
      ref={inputRef}
      type="range"
      className="scan-fine-slider"
      aria-label={label}
      aria-valuetext={formatAngle(value)}
      min={FINE_ROTATION_MIN}
      max={FINE_ROTATION_MAX}
      step={FINE_ROTATION_STEP}
      value={value}
      disabled={disabled}
      onChange={(event) => onMove(Number(event.target.value))}
      data-testid="scan-editor-fine-slider"
    />
  )
}
