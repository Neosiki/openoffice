import {
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react'
import type { DocumentRole, DocumentRow } from '@genoffice/project-store/bundle-api'
import type { WorkDocument } from '@genoffice/project-store/work-api'
import { useI18n } from '../locale'
import { generateEntryLabel } from '../generate/home-entry'
import { useProjectTabText } from '../i18n/project-tab'
import { RowContent } from './DocumentRowContent'
import { RowMenu, type MenuPoint, type RowMenuItem } from './row-menu'
import type { ShowView } from './views'
import { toldBy, type RowItem } from './work/made-items'
import { isReady, waitsInDocument } from './work/state-text'
import { useWorkText } from './work/work-text'
import { WorkRowContent, type WorkActions } from './work/WorkRows'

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
  /** its sources changed, and it stays as it is */
  keepAsIs: (path: string) => void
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
  work?: WorkActions
  /** off: only documents whose changes are made can have something done by `work` */
  aiOn?: boolean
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
  const { rows, role, actions, aiOn = false } = props
  const work = (aiOn && props.work) || null
  const workFor = (job: WorkDocument): WorkActions | null => (isReady(job) && props.work) || work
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
    if (job?.state.kind === 'asking') work?.answer(job.id)
    else if (document) actions.open(document.path)
    else if (job?.state.kind === 'done') actions.open(job.state.path)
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
    const mayTakeOff = !!job && (job.state.kind === 'stopped' || waitsInDocument(job))
    const own = mayTakeOff ? workFor(job) : null
    const takeOff: RowMenuItem[] = own
      ? [{ key: 'take-off', label: workTx('takeOff'), run: () => own.takeOff(job!.id) }]
      : []
    if (!document) return takeOff
    const { path } = document
    const { setRole, hideFromAi } = actions
    const other: DocumentRole = role === 'made' ? 'reference' : 'made'
    return [
      ...takeOff,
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
              {row.document && toldBy(row) !== 'work' ? (
                <RowContent
                  {...props}
                  work={work}
                  row={row.document}
                  item={row}
                  reachable={row.id === tabStop}
                  menuOpen={menu?.row.id === row.id}
                  onMenu={(at) => setMenu({ row, at })}
                />
              ) : (
                <WorkRowContent
                  work={row.work!}
                  document={row.document}
                  actions={workFor(row.work!)}
                  aiOn={aiOn}
                  open={actions.open}
                  showChanges={(path) => actions.onShow({ kind: 'changes', path })}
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
