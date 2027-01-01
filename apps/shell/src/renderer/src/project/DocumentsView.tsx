import { useCallback, useMemo, useRef, useState, type ReactElement } from 'react'
import { createPortal } from 'react-dom'
import type { ProjectId } from '@genoffice/project-store'
import type {
  BundleDone,
  BundleSnapshot,
  DocumentRole,
  DocumentRow,
} from '@genoffice/project-store/bundle-api'
import { openGenerateWithPaths } from '../generate/home-entry'
import { useProjectTabText } from '../i18n/project-tab'
import { diskPath, nameOf } from './document-path'
import { rowOf, type DocumentActions } from './document-rows'
import { DocumentSection } from './DocumentSection'
import { doneText } from './done-text'
import { rowMain } from './focus'
import { QuickLook } from './QuickLook'
import { ReferenceSection, shownReferences } from './ReferenceSection'
import type { DraggedDocument } from './section-drop'
import { SharedSection } from './SharedSection'
import { useNextFocus } from './use-next-focus'
import type { Message } from './view-message'
import type { ShowView } from './views'
import { madeItems } from './work/made-items'
import { startMessage, useStart } from './work/use-start'
import type { Work } from './work/use-work'
import { useWorkText } from './work/work-text'
import { WorkNotice } from './work/WorkNotice'
import type { WorkActions } from './work/WorkRows'

export interface DocumentsViewProps {
  projectId: ProjectId
  snapshot: BundleSnapshot
  /** the documents its AI is asked for */
  work: Work
  /** on screen; it stays mounted under the other views */
  active: boolean
  aiOn: boolean
  reload: () => Promise<void>
  onShow: ShowView
}

/** [Go on with all], where a document has its id */
const ALL = 'all'

/** The project tab's first screen: the shared content, the documents made, the reference documents */
export function DocumentsView(props: DocumentsViewProps): ReactElement {
  const { projectId, snapshot, work, active, aiOn, reload, onShow } = props
  const tx = useProjectTabText('documents')
  const shell = useProjectTabText('shell')
  const workTx = useWorkText()
  const [message, setMessage] = useState<(Message & { failed: boolean }) | null>(null)
  const [traced, setTraced] = useState<string | null>(null)
  const [dragged, setDragged] = useState<DraggedDocument | null>(null)
  const [previewed, setPreviewed] = useState<string | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const nextFocus = useNextFocus(box)
  const { pressed, isChecking, begin } = useStart()
  const { folderPath } = snapshot.project
  const readOnly = snapshot.newer || snapshot.unwritable

  const act = async (call: () => Promise<BundleDone> | undefined): Promise<boolean> => {
    setMessage(null)
    let status: BundleDone['status'] | undefined
    try {
      status = (await call())?.status
    } catch {
      status = undefined
    }
    if (status !== 'ok') setMessage({ text: doneText(shell, status), failed: true })
    // a refusal too can mean that the screen is behind
    await reload()
    return status === 'ok'
  }

  const open = async (path: string): Promise<void> => {
    setMessage(null)
    let opened = false
    try {
      opened = (await window.projectBundleApi?.openDocument({ projectId, path }))?.status === 'ok'
    } catch {
      // said below
    }
    if (!opened) setMessage({ text: tx('openFailed', { name: nameOf(path) }), failed: true })
  }

  const hideFromAi = async (path: string): Promise<void> => {
    const done = await act(() => window.projectFolderApi?.addIgnore({ projectId, relPath: path }))
    if (done) setMessage({ text: tx('hidden', { name: nameOf(path) }), failed: false })
  }

  const answerDiffers = async (row: DocumentRow, answer: 'align' | 'keep'): Promise<void> => {
    const shared = row.state.kind === 'differs' ? row.state.shared : []
    const done = await act(() =>
      window.projectBundleApi?.answerDiffers({ projectId, path: row.path, answer }),
    )
    if (done && answer === 'align') onShow({ kind: 'align', shared })
  }

  const actions: DocumentActions = {
    open: (path) => void open(path),
    preview: setPreviewed,
    reveal: (path) => void window.aiOffice.revealPath(diskPath(folderPath, path)),
    makeNew: (path) => openGenerateWithPaths([diskPath(folderPath, path)]),
    ...(!readOnly && {
      setRole: (path: string, role: DocumentRole) => {
        setDragged(null)
        void act(() =>
          window.projectBundleApi?.setRoles({ projectId, documents: [{ path, role }] }),
        )
      },
    }),
    ...(!snapshot.unwritable && { hideFromAi: (path: string) => void hideFromAi(path) }),
    answerDiffers: (row, answer) => void answerDiffers(row, answer),
    keepAsIs: (path) => void keepAsIs(path),
    tryAgain: () => void reload(),
    onShow,
  }

  const items = madeItems(snapshot, work.snapshot)
  /** the line of a document of the work, wherever its file is by then */
  const rowsOf = (id: string): string[] => {
    const item = items.find((each) => each.work?.id === id)
    return [`work:${id}`, ...(item ? [rowOf(item)] : [])]
  }

  /** changes the work in a way that needs no AI; `focus`: the rows that take the focus then */
  const change = async (
    call: () => Promise<void> | undefined,
    focus: string[] = [],
  ): Promise<void> => {
    setMessage(null)
    if (focus.length > 0) nextFocus(focus)
    try {
      await call()
    } catch {
      setMessage({ text: shell('failed'), failed: true })
    }
    await work.reload()
  }

  /** one document, or all that have stopped */
  const resume = async (id?: string): Promise<void> => {
    if (pressed !== null) return
    if (id === undefined) nextFocus(['work:stop'])
    await start(id ?? ALL, () =>
      window.projectWorkApi?.resume({ projectId, ...(id !== undefined && { id }) }),
    )
  }

  const start = async (what: string, ask: Parameters<typeof begin>[1]): Promise<void> => {
    setMessage(null)
    const outcome = await begin(what, ask)
    if (!outcome) return
    if (outcome.status !== 'ok') {
      setMessage({ ...startMessage(workTx, shell, outcome, 'document'), failed: true })
    }
    await work.reload()
  }

  const keepAsIs = async (path: string): Promise<void> => {
    nextFocus([`document:${path}`])
    await act(() => window.projectWorkApi?.keepAsIs({ projectId, path }))
    await work.reload()
  }

  const takeOff = (id: string): void => {
    const rows = items.map(rowOf)
    const at = items.findIndex((item) => item.id === id)
    // the line of a document that exists stays
    const own = items[at]?.document ? [rows[at]!] : []
    void change(
      () => window.projectWorkApi?.remove({ projectId, id }),
      [...own, ...rows.slice(at + 1), ...rows.slice(0, at).reverse()],
    )
  }

  const workActions: WorkActions = {
    stop: (id) => void change(() => window.projectWorkApi?.stop({ projectId, id }), rowsOf(id)),
    resume: (id) => void resume(id),
    takeOff,
    answer: (id) => onShow({ kind: 'question', id }),
    // its plan opens by itself, as every new one does
    reflect: (path) => {
      if (pressed === null)
        void start(path, () => window.projectWorkApi?.reflect({ projectId, path }))
    },
    pressed,
  }

  const onSeenMove = useCallback(
    (path: string) => {
      window.projectBundleApi?.seenMove({ projectId, path }).catch(() => undefined)
    },
    [projectId],
  )
  const sharedNames = useMemo(
    () => new Map(snapshot.shared.map((row) => [row.id, row.name])),
    [snapshot.shared],
  )
  const tracedName = traced === null ? undefined : sharedNames.get(traced)
  const madeRows = items.flatMap(({ document }) => document ?? [])
  const paths = [...madeRows, ...shownReferences(snapshot.reference)].map((row) =>
    diskPath(folderPath, row.path),
  )

  return (
    <div ref={box} className="project-view is-documents">
      {readOnly && (
        <p className="project-notice" role="note">
          {shell(snapshot.newer ? 'newer' : 'unwritable')}
        </p>
      )}
      <div className="project-messages" role={message?.failed ? 'alert' : 'status'}>
        {message && (
          <p className={message.quiet ? 'project-said' : 'project-notice'}>{message.text}</p>
        )}
        {isChecking && !message && <p className="project-notice">{workTx('checking')}</p>}
      </div>
      <WorkNotice
        work={work.snapshot}
        aiOn={aiOn}
        resuming={pressed !== null}
        onViewPlan={() => onShow({ kind: 'plan' })}
        onDiscardPlan={() => void change(() => window.projectWorkApi?.discardPlan({ projectId }))}
        onStopAll={() =>
          void change(() => window.projectWorkApi?.stop({ projectId }), ['work:resume'])
        }
        onGiveUp={() =>
          void change(() => window.projectWorkApi?.remove({ projectId }), ['work:undo'])
        }
        onUndo={() =>
          void change(() => window.projectWorkApi?.undoRemove({ projectId }), ['work:resume'])
        }
        onResumeAll={() => void resume()}
        onChangeAi={() => onShow({ kind: 'settings', section: 'work' })}
      />
      <SharedSection
        projectId={projectId}
        snapshot={snapshot}
        readOnly={readOnly}
        aiOn={aiOn}
        traced={tracedName === undefined ? null : traced}
        onTrace={setTraced}
        onShow={onShow}
        reload={reload}
        act={act}
      />
      <DocumentSection
        rows={snapshot.made}
        items={items}
        actions={actions}
        work={workActions}
        aiOn={aiOn}
        sharedNames={sharedNames}
        trace={
          traced !== null && tracedName !== undefined ? { id: traced, name: tracedName } : null
        }
        dragged={dragged}
        onDrag={setDragged}
        active={active}
        onSeenMove={onSeenMove}
      />
      <ReferenceSection
        rows={snapshot.reference}
        otherCount={snapshot.otherCount}
        aiOn={aiOn}
        actions={actions}
        sharedNames={sharedNames}
        dragged={dragged}
        onDrag={setDragged}
      />
      {previewed !== null &&
        active &&
        createPortal(
          <QuickLook
            path={diskPath(folderPath, previewed)}
            paths={paths}
            onStep={(path) => {
              const rows = [...snapshot.made, ...snapshot.reference]
              const next = rows.find((row) => diskPath(folderPath, row.path) === path)
              if (!next || !box.current) return
              setPreviewed(next.path)
              rowMain(box.current, `document:${next.path}`)?.focus()
            }}
            onOpen={() => {
              setPreviewed(null)
              actions.open(previewed)
            }}
            onClose={() => setPreviewed(null)}
          />,
          document.body,
        )}
    </div>
  )
}
