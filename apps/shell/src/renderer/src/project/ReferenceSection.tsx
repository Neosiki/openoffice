import type { ReactElement } from 'react'
import type { DocumentRow } from '@genoffice/project-store/bundle-api'
import { IconChevronRight } from '@genoffice/ui/icons'
import { useProjectTabText } from '../i18n/project-tab'
import { DocumentRows, type DocumentRowsProps } from './document-rows'
import { sectionDrop, type DraggedDocument } from './section-drop'
import { plainItem } from './work/made-items'

/** Rows of this section; the folder's other files are in the settings */
const SHOWN = 5

export interface ReferenceSectionProps extends Pick<
  DocumentRowsProps,
  'actions' | 'sharedNames' | 'onDrag'
> {
  /** the most recent first */
  rows: readonly DocumentRow[]
  /** files of the folder beside all documents main listed */
  otherCount: number
  dragged: DraggedDocument | null
}

export const shownReferences = (rows: readonly DocumentRow[]): readonly DocumentRow[] =>
  rows.slice(0, SHOWN)

/** Files the documents are made from: read, never changed */
export function ReferenceSection(props: ReferenceSectionProps): ReactElement {
  const { actions } = props
  const tx = useProjectTabText('documents')
  const drop = sectionDrop('reference', props.dragged, actions.setRole)
  const rows = shownReferences(props.rows)
  const others = props.otherCount + props.rows.length - rows.length
  return (
    <section
      className={`project-section${drop.waiting ? ' is-drop' : ''}`}
      aria-labelledby="project-reference"
      {...drop.handlers}
    >
      <div className="project-section-head">
        <h2 id="project-reference">{tx('reference')}</h2>
        <p>{drop.waiting ? tx('referenceDrop') : tx('referenceLead')}</p>
      </div>
      <DocumentRows
        {...props}
        rows={rows.map(plainItem)}
        role="reference"
        labelledBy="project-reference"
      >
        {rows.length === 0 && others === 0 && (
          <p className="project-empty">{tx('referenceEmpty')}</p>
        )}
        {others > 0 && (
          <button
            type="button"
            className="project-more-files"
            onClick={() => actions.onShow({ kind: 'settings', section: 'files' })}
          >
            {tx('otherFiles', { count: others })}
            <IconChevronRight />
          </button>
        )}
      </DocumentRows>
    </section>
  )
}
