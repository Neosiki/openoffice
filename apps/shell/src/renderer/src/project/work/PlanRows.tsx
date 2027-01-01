import type { ReactElement, ReactNode } from 'react'
import type { CannotChange, PlannedDocument, WorkPlan } from '@genoffice/project-store/work-api'
import { FileBadge } from '../../Home'
import { useProjectTabText } from '../../i18n/project-tab'
import { useI18n } from '../../locale'
import { folderOf, nameOf } from '../document-path'
import type { PlannedStart } from './plan-starts'
import { cannotText } from './stop-text'
import { fromText, joined, titleOf, useEditText, useWorkText } from './work-text'

/** The documents of a plan: the ones to change, the ones to make, and those left out */

interface RowProps {
  id: string
  name: string
  folder?: string
  ext: string
  isOut?: boolean
  lines: (string | null | undefined)[]
  children: ReactNode
}

function Row({ id, name, folder, ext, isOut = false, lines, children }: RowProps): ReactElement {
  return (
    <li
      className={`project-row work-planned${isOut ? ' is-out' : ''}`}
      // the same wherever it stands: a document can move up from those left out
      data-row={`plan:${id}`}
    >
      <div className="project-row-text">
        <span className="project-row-icon">
          <FileBadge ext={ext} size={28} />
        </span>
        <div className="project-row-lines">
          <div className="project-row-name">
            {name}
            {folder && <span className="project-faint"> {folder}</span>}
          </div>
          {lines.map(
            (line, index) =>
              line && (
                <div key={index} className="project-row-sub">
                  {line}
                </div>
              ),
          )}
        </div>
      </div>
      <div className="project-row-state">{children}</div>
    </li>
  )
}

export interface PlannedRowsProps {
  labelledBy: string
  documents: readonly PlannedDocument[]
  starts: ReadonlyMap<string, PlannedStart>
  /** said when nothing is left */
  empty: string
  onTakeOff: (id: string) => void
  onWay: (id: string, how: 'new' | 'copy') => void
}

/** What starts: to change, or to make */
export function PlannedRows(props: PlannedRowsProps): ReactElement {
  const { documents } = props
  return (
    <div className="project-frame">
      {documents.length > 0 ? (
        <ul className="project-rows" aria-labelledby={props.labelledBy}>
          {documents.map((each) => (
            <PlannedRow
              key={each.id}
              document={each}
              start={props.starts.get(each.id)!}
              onTakeOff={() => props.onTakeOff(each.id)}
              onWay={(how) => props.onWay(each.id, how)}
            />
          ))}
        </ul>
      ) : (
        <p className="project-empty">{props.empty}</p>
      )}
    </div>
  )
}

function PlannedRow({
  document,
  start,
  onTakeOff,
  onWay,
}: {
  document: PlannedDocument
  start: PlannedStart
  onTakeOff: () => void
  onWay: (how: 'new' | 'copy') => void
}): ReactElement {
  const { base, format, from, how, id, name, summary } = document
  const tx = useWorkText()
  const edit = useEditText()
  const { lang } = useI18n()
  const when = {
    now: () => tx('startsNow'),
    behind: () => tx('startsBehind'),
    nth: () => tx('startsNth', { place: start.how === 'nth' ? start.place : 0 }),
    after: () =>
      tx('startsAfter', {
        names: start.how === 'after' ? joined(lang, start.names.map(titleOf)) : '',
      }),
  }[start.how]()
  const isEdit = how === 'edit'
  const about = {
    edit: () => [summary],
    copy: () => [summary, base && edit('copiedFrom', { name: nameOf(base) })],
    new: () => [fromText(tx, 'written', from)],
  }[how ?? 'new']()
  return (
    <Row
      {...{ id, name, ext: format, lines: about }}
      {...(isEdit && base && { folder: folderOf(base) })}
    >
      {!isEdit && base !== undefined && (
        <select
          className="project-input work-way"
          aria-label={`${edit('way')}: ${name}`}
          value={how === 'copy' ? 'copy' : 'new'}
          onChange={(event) => onWay(event.target.value === 'copy' ? 'copy' : 'new')}
        >
          <option value="copy">{edit('wayCopy')}</option>
          <option value="new">{edit('wayNew')}</option>
        </select>
      )}
      <span>{when}</span>
      <button
        type="button"
        className="project-link"
        data-row-main=""
        aria-label={`${tx('takeOff')}: ${name}`}
        onClick={onTakeOff}
      >
        {tx('takeOff')}
      </button>
    </Row>
  )
}

/** The person can put these right in the document itself */
const RIGHT_THERE: ReadonlySet<CannotChange> = new Set<CannotChange>([
  ...(['tracked', 'hides', 'cloud-only'] as const),
])

export interface CannotRowsProps {
  documents: NonNullable<WorkPlan['cannot']>
  onMove: (path: string, id: string) => void
  onOpen: (path: string) => void
}

/** Asked for as well, and not possible: each with its reason and what the person can do */
export function CannotRows({ documents, onMove, onOpen }: CannotRowsProps): ReactElement {
  const tx = useWorkText()
  const edit = useEditText()
  const texts = useProjectTabText('documents')
  const mayBeRight = documents.some(({ why }) => RIGHT_THERE.has(why))
  return (
    <section className="project-section" aria-labelledby="work-cannot">
      <div className="project-section-head">
        <h2 id="work-cannot">{edit('cannot', { count: documents.length })}</h2>
        {mayBeRight && <p>{edit('cannotLead')}</p>}
      </div>
      <div className="project-frame">
        <ul className="project-rows" aria-labelledby="work-cannot">
          {documents.map(({ id, path, how, why }) => {
            const name = nameOf(path)
            const reason = cannotText(tx, why)
            return (
              <Row
                key={id}
                {...{ id, name, folder: folderOf(path), isOut: true }}
                ext={name.slice(name.lastIndexOf('.') + 1).toLowerCase()}
                lines={[how === 'copy' ? edit('cannotCopy', { why: reason }) : reason]}
              >
                {why === 'reference' && how === 'edit' && (
                  <button
                    type="button"
                    className="project-link"
                    data-row-main=""
                    aria-label={`${edit('moveUp')}: ${name}`}
                    onClick={() => onMove(path, id)}
                  >
                    {edit('moveUp')}
                  </button>
                )}
                {RIGHT_THERE.has(why) && (
                  <button
                    type="button"
                    className="project-button"
                    data-row-main=""
                    aria-label={`${texts('openDocument')}: ${name}`}
                    onClick={() => onOpen(path)}
                  >
                    {texts('openDocument')}
                  </button>
                )}
              </Row>
            )
          })}
        </ul>
      </div>
    </section>
  )
}
