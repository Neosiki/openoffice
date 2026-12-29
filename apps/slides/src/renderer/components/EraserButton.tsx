/** Draw tab: the eraser, with how much of a stroke it takes under its caret. */
import { useI18n } from '../i18n/locale'
import { ERASER_KINDS, type EraserKind } from '../ink-erase'
import { IconEraser } from './icons'
import { BIG, RbCaret, closeSiblingPanels, type RibbonTabCtx } from './ribbon-shared'

const LABEL = {
  stroke: 'ribbonEraserStroke',
  small: 'ribbonEraserSmall',
  medium: 'ribbonEraserMedium',
  segment: 'ribbonEraserSegment',
} as const

export function EraserButton({
  rb,
  hasDoc,
  on,
  kind,
  onToggle,
  onKind,
}: {
  rb: Pick<RibbonTabCtx, 'closePanels' | 'insertDrop' | 'setInsertDrop'>
  hasDoc: boolean
  /** the eraser is in hand */
  on: boolean
  kind: EraserKind
  onToggle: () => void
  onKind: (kind: EraserKind) => void
}) {
  const { t } = useI18n()
  const open = rb.insertDrop === 'eraser'
  return (
    <div className="rb-drop-wrap">
      <button
        className={`rb-big rb-split${on ? ' active' : ''}`}
        disabled={!hasDoc}
        data-tip={t('ribbonEraserTip')}
        onClick={onToggle}
      >
        <span className="rb-big-icon">
          <span className="rb-split-main">
            <IconEraser size={BIG} />
          </span>
          <span
            className={`rb-caret-hit${open ? ' active' : ''}`}
            role="button"
            aria-label={t('ribbonEraserKinds')}
            data-tip={t('ribbonEraserKinds')}
            onMouseDown={(e) => {
              e.stopPropagation()
              closeSiblingPanels(e, rb.closePanels, 'insert')
            }}
            onClick={(e) => {
              e.stopPropagation()
              if (hasDoc) rb.setInsertDrop(open ? null : 'eraser')
            }}
          >
            <RbCaret />
          </span>
        </span>
        <span>{t('ribbonEraser')}</span>
      </button>
      {open && (
        <div className="rb-drop rb-menu" role="menu" onMouseDown={(e) => e.stopPropagation()}>
          {ERASER_KINDS.map((k) => (
            <button
              key={k}
              role="menuitemradio"
              aria-checked={k === kind}
              className={k === kind ? 'active' : ''}
              onClick={() => {
                rb.setInsertDrop(null)
                onKind(k)
              }}
            >
              {t(LABEL[k])}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
