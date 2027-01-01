import { useEffect, useState, type ReactElement } from 'react'
import type { DocumentRow } from '@genoffice/project-store/bundle-api'
import { IconPlus } from '@genoffice/ui/icons'
import { useProjectTabText } from '../i18n/project-tab'
import { DocumentRows, type DocumentRowsProps } from './document-rows'
import { sectionDrop, type DraggedDocument } from './section-drop'
import type { RowItem } from './work/made-items'

export interface DocumentSectionProps extends Pick<
  DocumentRowsProps,
  'actions' | 'work' | 'aiOn' | 'sharedNames' | 'trace' | 'onDrag'
> {
  rows: readonly DocumentRow[]
  /** the same documents with those the AI is asked for, as the list shows them */
  items: readonly RowItem[]
  dragged: DraggedDocument | null
  /** the section is on screen, not under another view */
  active: boolean
  /** the line on a document the app moved here was shown */
  onSeenMove: (path: string) => void
}

/** The documents the person makes: the ones aligning may change */
export function DocumentSection(props: DocumentSectionProps): ReactElement {
  const { rows, items, actions, active, onSeenMove } = props
  const tx = useProjectTabText('documents')
  const drop = sectionDrop('made', props.dragged, actions.setRole)
  const toConfirm = rows.filter((row) => row.changed > 0).length

  // main tells of a move until it was seen; the line stays for as long as this page does
  const [moved, setMoved] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    if (!active || document.visibilityState !== 'visible') return
    const fresh = rows.filter((row) => row.movedByApp && !moved.has(row.path))
    if (fresh.length === 0) return
    setMoved(new Set([...moved, ...fresh.map((row) => row.path)]))
    for (const row of fresh) onSeenMove(row.path)
  }, [active, rows, moved, onSeenMove])

  return (
    <section
      className={`project-section${drop.waiting ? ' is-drop' : ''}`}
      aria-labelledby="project-made"
      {...drop.handlers}
    >
      <div className="project-section-head">
        <h2 id="project-made">{tx('made')}</h2>
        <p>
          {drop.waiting ? tx('madeDrop') : toConfirm > 0 && tx('toConfirm', { count: toConfirm })}
        </p>
        {/* with fewer than two the shared content above asks for documents itself; absent like
            the other changes of a document's role while none can be kept */}
        {actions.setRole && rows.length >= 2 && (
          <button
            type="button"
            className="project-link project-head-action"
            aria-label={tx('addDocumentsAria')}
            onClick={() => actions.onShow({ kind: 'pick' })}
          >
            <IconPlus />
            {tx('addDocuments')}
          </button>
        )}
      </div>
      <DocumentRows {...props} rows={items} role="made" labelledBy="project-made" moved={moved}>
        {items.length === 0 && <p className="project-empty">{tx('madeEmpty')}</p>}
      </DocumentRows>
    </section>
  )
}
