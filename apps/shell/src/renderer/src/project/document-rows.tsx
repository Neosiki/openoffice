import {
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react'
import { projectFullTime, projectRelativeTime } from '@genoffice/ui'
import type { DocumentRole, DocumentRow } from '@genoffice/project-store/bundle-api'
import { FileBadge } from '../Home'
import { useI18n } from '../locale'
import { generateEntryLabel } from '../generate/home-entry'
import { useProjectTabText } from '../i18n/project-tab'
import { folderOf } from './document-path'
import { REFUSALS } from './refusal'
import { MoreButton, RowMenu, type MenuPoint, type RowMenuItem } from './row-menu'
import type { ShowView } from './views'
import { toldBy, type RowItem } from './work/made-items'
import { fromText, useWorkText } from './work/work-text'
import { NewDocument, WorkRowContent, type WorkActions } from './work/WorkRows'

/** What a row can have done to its document */
export interface DocumentActions {
  open: (path: string) => void
  preview: (path: string) => void
  reveal: (path: string) => void
  /** the window that makes a new document, with this one as its material */
  makeNew: (path: string) => void
  /** absent while the project's file cannot be changed */
  setRole?: (path: string, role: DocumentRole) => void
  /** absent while the project's folder cannot be written */
  hideFromAi?: (path: string) => void
  /** what the person says about a document that says something else */
  answerDiffers: (row: DocumentRow, answer: 'align' | 'keep') => void
  tryAgain: () => void
  onShow: ShowView
}

/** The shared item whose places the rows tell */
export interface Trace {
  id: string
  name: string
}

export interface DocumentRowsProps {
  rows: readonly RowItem[]
  role: DocumentRole
  /** the id of the heading that names the list */
  labelledBy: string
  actions: DocumentActions
  /** null while AI is off */
  work?: WorkActions | null
  /** names of the shared items by their ids */
  sharedNames: ReadonlyMap<string, string>
  trace?: Trace | null
  /** rows the app moved here, told on the row */
  moved?: ReadonlySet<string>
  /** a row is being dragged, or not any more */
  onDrag: (dragged: { path: string; role: DocumentRole } | null) => void
  /** a last line in the same frame */
  children?: ReactNode
}

/** What a line is about, the same before and after its document is there (see `FocusSpot`) */
export const rowOf = ({ document, work }: RowItem): string => {
  if (document) return `document:${document.path}`
  return work.state.kind === 'done' ? `document:${work.state.path}` : `work:${work.id}`
}

const nameOfRow = ({ document, work }: RowItem): string => (document ?? work).name

/** Files dragged inside this page; another page has no use for the type */
const DRAG_TYPE = 'application/x-genoffice-project-document'

const isInRow = (event: { target: EventTarget; currentTarget: EventTarget }): boolean =>
  event.target !== event.currentTarget

/**
 * One list of documents: one tab stop, the arrow keys between the rows, and Tab
 * from the row on to its buttons.
 */
export function DocumentRows(props: DocumentRowsProps): ReactElement {
  const { rows, role, actions, work = null } = props
  const tx = useProjectTabText('documents')
  const workTx = useWorkText()
  const { lang } = useI18n()
  const list = useRef<HTMLUListElement>(null)
  const [current, setCurrent] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ row: RowItem; at: MenuPoint } | null>(null)
  const tabStop = rows.some((row) => row.id === current) ? current : rows[0]?.id

  const focusRow = (id: string | undefined): void => {
    const nodes = [...(list.current?.querySelectorAll<HTMLElement>('[role="row"]') ?? [])]
    nodes[rows.findIndex((row) => row.id === id)]?.focus()
  }

  const openRow = ({ document, work: job }: RowItem): void => {
    if (document) actions.open(document.path)
    else if (job.state.kind === 'done') actions.open(job.state.path)
    else if (job.state.kind === 'asking') work?.answer(job.id)
  }

  const rowKeys = (event: KeyboardEvent, row: RowItem): void => {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
    const index = rows.indexOf(row)
    const steps: Record<string, number> = {
      ArrowDown: Math.min(index + 1, rows.length - 1),
      ArrowUp: Math.max(index - 1, 0),
      Home: 0,
      End: rows.length - 1,
    }
    const next = steps[event.key]
    if (next !== undefined) focusRow(rows[next]?.id)
    // these belong to the button when one in the row has the focus
    else if (isInRow(event)) return
    else if (event.key === 'Enter') openRow(row)
    else if (event.key === ' ' && row.document) actions.preview(row.document.path)
    else return
    event.preventDefault()
  }

  const openMenu = (event: MouseEvent<HTMLElement>, row: RowItem): void => {
    event.preventDefault()
    if (menuItems(row).length === 0) return
    // the menu key has no place of its own to tell
    const byPointer = !!(event.nativeEvent as PointerEvent).pointerType || event.button === 2
    const box = event.currentTarget.getBoundingClientRect()
    const rightToLeft = document.documentElement.dir === 'rtl'
    setMenu({
      row,
      at: byPointer
        ? { x: event.clientX, y: event.clientY }
        : { x: rightToLeft ? box.right : box.left, y: box.bottom },
    })
  }

  const menuItems = ({ document, work: job }: RowItem): RowMenuItem[] => {
    if (!document) {
      return work && job.state.kind === 'stopped'
        ? [{ key: 'take-off', label: workTx('takeOff'), run: () => work.takeOff(job.id) }]
        : []
    }
    const { path } = document
    const { setRole, hideFromAi } = actions
    const other: DocumentRole = role === 'made' ? 'reference' : 'made'
    return [
      { key: 'open', label: tx('open'), run: () => actions.open(path) },
      ...(setRole
        ? [
            {
              key: 'role',
              label: tx(other === 'made' ? 'toMade' : 'toReference'),
              run: () => setRole(path, other),
            },
          ]
        : []),
      ...(hideFromAi
        ? [{ key: 'hide', label: tx('hideFromAi'), run: () => hideFromAi(path) }]
        : []),
      {
        key: 'make',
        label: generateEntryLabel(lang, 'homeMakeFromFile'),
        run: () => actions.makeNew(path),
      },
      { key: 'reveal', label: tx('reveal'), run: () => actions.reveal(path) },
    ]
  }

  return (
    <div className="project-frame">
      {rows.length > 0 && (
        <ul ref={list} role="grid" aria-labelledby={props.labelledBy} className="project-rows">
          {rows.map((row) => (
            <li
              key={row.id}
              role="row"
              className="project-row"
              data-row={rowOf(row)}
              data-row-main=""
              tabIndex={row.id === tabStop ? 0 : -1}
              draggable={!!row.document && !!actions.setRole}
              onDragStart={(event) => {
                if (!row.document) return
                event.dataTransfer.setData(DRAG_TYPE, row.document.path)
                event.dataTransfer.effectAllowed = 'move'
                props.onDrag({ path: row.document.path, role })
              }}
              onDragEnd={() => props.onDrag(null)}
              onFocus={() => setCurrent(row.id)}
              onKeyDown={(event) => rowKeys(event, row)}
              onContextMenu={(event) => openMenu(event, row)}
              onDoubleClick={(event) => {
                if (!(event.target as Element).closest('button')) openRow(row)
              }}
            >
              {row.document ? (
                <RowContent
                  {...props}
                  row={row.document}
                  madeFrom={toldBy(row) === 'new' ? (row.work?.from ?? []) : null}
                  reachable={row.id === tabStop}
                  menuOpen={menu?.row.id === row.id}
                  onMenu={(at) => setMenu({ row, at })}
                />
              ) : (
                <WorkRowContent
                  work={row.work}
                  actions={work}
                  open={actions.open}
                  reachable={row.id === tabStop}
                  hasMenu={menuItems(row).length > 0}
                  menuOpen={menu?.row.id === row.id}
                  onMenu={(at) => setMenu({ row, at })}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {props.children}
      {menu && (
        <RowMenu
          at={menu.at}
          label={nameOfRow(menu.row)}
          items={menuItems(menu.row)}
          onClose={(refocus) => {
            setMenu(null)
            if (refocus) focusRow(menu.row.id)
          }}
        />
      )}
    </div>
  )
}

interface RowContentProps extends DocumentRowsProps {
  row: DocumentRow
  /** the AI made it and nobody opened it yet: what it was made from; null for any other */
  madeFrom: readonly string[] | null
  /** its buttons are in the tab order: the list has its tab stop on this row */
  reachable: boolean
  menuOpen: boolean
  onMenu: (at: MenuPoint) => void
}

function RowContent(props: RowContentProps): ReactElement {
  const { row, role, actions, trace, sharedNames, reachable, madeFrom } = props
  const { state } = row
  const tx = useProjectTabText('documents')
  const shell = useProjectTabText('shell')
  const { lang } = useI18n()
  const workTx = useWorkText()
  const from =
    (madeFrom && fromText(workTx, 'made', madeFrom)) ??
    (row.madeFrom.length > 0 ? madeFromText(tx, row.madeFrom) : null)
  const [deciding, setDeciding] = useState(false)
  const tabIndex = reachable ? 0 : -1
  const { setRole } = actions
  const folder = folderOf(row.path)
  const traced = trace ? (row.places[trace.id] ?? 0) : 0
  const refusal = state.kind === 'blocked' ? REFUSALS[state.why] : null
  const named = (label: string): string => `${label}: ${row.name}`

  const button = (label: string, run: () => void, more: object = {}): ReactElement => (
    <button
      type="button"
      className="project-button"
      tabIndex={tabIndex}
      aria-label={named(label)}
      onClick={run}
      {...more}
    >
      {label}
    </button>
  )

  return (
    <>
      <div role="gridcell" className="project-row-text">
        <span className="project-row-icon">
          <FileBadge ext={row.ext} size={role === 'made' ? 28 : 20} />
        </span>
        <div className="project-row-lines">
          <div className="project-row-name" title={row.path}>
            <span>{row.name}</span>
            {folder && <span className="project-faint"> {folder}</span>}
            {trace && traced > 0 && (
              <span className="project-trace">
                {' '}
                {tx('trace', { name: trace.name, count: traced })}
              </span>
            )}
          </div>
          {from && <div className="project-row-sub">{from}</div>}
          {refusal && <div className="project-row-sub">{tx(refusal.why)}</div>}
          {props.moved?.has(row.path) && (
            <div className="project-row-sub">
              <span>{tx('moved')}</span>
              {setRole && (
                <button
                  type="button"
                  className="project-link"
                  tabIndex={tabIndex}
                  aria-label={named(tx('toReferenceShort'))}
                  onClick={() => setRole(row.path, 'reference')}
                >
                  {tx('toReferenceShort')}
                </button>
              )}
            </div>
          )}
          {state.kind === 'differs' && deciding && (
            <div className="project-row-sub">
              {button(tx('differsAlign'), () => actions.answerDiffers(row, 'align'))}
              {button(tx('differsKeep'), () => actions.answerDiffers(row, 'keep'))}
            </div>
          )}
        </div>
      </div>
      <div role="gridcell" className="project-row-state">
        {row.changed > 0 && state.kind !== 'changed' && (
          <button
            type="button"
            className="project-link"
            tabIndex={tabIndex}
            aria-label={named(tx('changed', { count: row.changed }))}
            onClick={() => actions.onShow({ kind: 'changes', path: row.path })}
          >
            {tx('changed', { count: row.changed })}
          </button>
        )}
        {state.kind === 'blocked' && (
          <>
            <strong>{tx('blocked')}</strong>
            {refusal?.step === 'open' && button(tx('openDocument'), () => actions.open(row.path))}
            {refusal?.step === 'again' && button(shell('tryAgain'), actions.tryAgain)}
          </>
        )}
        {state.kind === 'old' && (
          <>
            <strong>{tx('old', { count: state.count })}</strong>
            {button(tx('showOld'), () => actions.onShow({ kind: 'align', path: row.path }))}
          </>
        )}
        {state.kind === 'differs' && (
          <>
            <strong>
              {tx('differs', {
                names: listText(
                  lang,
                  state.shared.map((id) => sharedNames.get(id) ?? id),
                ),
              })}
            </strong>
            {button(tx('differsAsk'), () => setDeciding((open) => !open), {
              'aria-expanded': deciding,
            })}
          </>
        )}
        {state.kind === 'changed' && (
          <>
            <strong>{tx('changed', { count: state.count })}</strong>
            {button(tx('confirm'), () => actions.onShow({ kind: 'changes', path: row.path }))}
          </>
        )}
        {state.kind === 'idle' && madeFrom && (
          <NewDocument name={row.name} tabIndex={tabIndex} onOpen={() => actions.open(row.path)} />
        )}
        {state.kind === 'idle' && !madeFrom && (
          <span title={projectFullTime(state.editedAt, lang)}>{editedText(tx, state, lang)}</span>
        )}
      </div>
      <div role="gridcell" className="project-row-more">
        <MoreButton
          name={row.name}
          tabIndex={tabIndex}
          open={props.menuOpen}
          onMenu={props.onMenu}
        />
      </div>
    </>
  )
}

type DocumentsText = ReturnType<typeof useProjectTabText<'documents'>>

/** "yesterday", "Mar 1": when a document was last edited, or nothing if that is not known */
export function editedText(
  tx: DocumentsText,
  { editedAt }: { editedAt: string },
  lang: Parameters<typeof projectRelativeTime>[2],
): string {
  const when = projectRelativeTime(editedAt, Date.now(), lang)
  return when && tx('edited', { when })
}

const listText = (lang: string, names: readonly string[]): string =>
  new Intl.ListFormat(lang, { type: 'unit', style: 'short' }).format(names)

/** Materials named on a row; the rest are counted */
const NAMED_MATERIALS = 2

function madeFromText(tx: DocumentsText, names: readonly string[]): string {
  const more = names.length - NAMED_MATERIALS
  const named = names.slice(0, NAMED_MATERIALS).join(', ')
  return more > 0
    ? tx('madeFromMore', { names: named, count: more })
    : tx('madeFrom', { names: named })
}
