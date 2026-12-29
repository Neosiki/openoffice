// The small menu by a picked strip of tape or picture: a row of named buttons, and a row that folds
// out under them. It has the look of the lasso's menu and its place beside the thing (menuPlace.ts),
// in the part of the pages that is seen: a picture may be larger than the screen.
import './lasso/lasso.css'
import { useRef, type ReactNode } from 'react'
import type { PdfFeaturePage } from '../../edit/types'
import { PAGE_MENU_WIDE_CLASS, usePageMenuPlace, type PageMenuAnchor } from './menuPlace'

export interface MarkMenuItem {
  readonly id: string
  readonly label: string
  readonly icon: ReactNode
  readonly onPress: () => void
  readonly expanded?: boolean
}

export interface MarkMenuProps {
  readonly label: string
  readonly anchor: PageMenuAnchor
  readonly page: Pick<PdfFeaturePage, 'width' | 'height'>
  readonly items: readonly MarkMenuItem[]
  readonly fold?: ReactNode
  readonly testId: string
}

export function MarkMenu({ label, anchor, page, items, fold, testId }: MarkMenuProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  // its buttons, its fold and what it stands beside
  const { left: l, top: t, right: r, bottom: b } = anchor
  const content = `${items.map((item) => item.id).join()} ${Boolean(fold)} ${l} ${t} ${r} ${b}`
  const { left, top, wide } = usePageMenuPlace(rootRef, anchor, page, content, true)
  return (
    <div
      ref={rootRef}
      className={`m-pdf-lasso-menu m-pdf-mark-menu ${wide ? PAGE_MENU_WIDE_CLASS : ''}`}
      style={{ left, top }}
      role="toolbar"
      aria-label={label}
      data-testid={testId}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="m-pdf-lasso-row">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            className="m-pdf-lasso-btn"
            onClick={item.onPress}
            aria-expanded={item.expanded}
            data-testid={`${testId}-${item.id}`}
          >
            {item.icon}
            <span className="m-pdf-lasso-btn-label">{item.label}</span>
          </button>
        ))}
      </div>
      {fold && (
        <div className="m-pdf-lasso-fold" role="group">
          {fold}
        </div>
      )}
    </div>
  )
}
