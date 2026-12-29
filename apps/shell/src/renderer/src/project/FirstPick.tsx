import { useEffect, useRef, useState, type FormEvent, type ReactElement } from 'react'
import type { ProjectId } from '@genoffice/project-store'
import type {
  BundleSnapshot,
  DocumentRow,
  PickableDocument,
} from '@genoffice/project-store/bundle-api'
import { useProjectTabText } from '../i18n/project-tab'
import { doneText } from './done-text'
import { PickList } from './PickList'
import { ViewHead } from './ViewHead'

export interface FirstPickProps {
  projectId: ProjectId
  /** the project as last read: files may have come to the folder since the list was made */
  asOf: BundleSnapshot
  /** the documents picked already */
  made: readonly DocumentRow[]
  /** shown because nothing was picked yet, not because the person asked for it */
  first: boolean
  /** chosen, or left without choosing */
  onDone: (changed: boolean) => void
}

/** Picking the documents that are kept in line with each other */
export function FirstPick({ projectId, asOf, made, first, onDone }: FirstPickProps): ReactElement {
  const tx = useProjectTabText('documents')
  const shell = useProjectTabText('shell')
  const [documents, setDocuments] = useState<readonly PickableDocument[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [asked, setAsked] = useState(0)
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const madePaths = useRef(new Set<string>())
  /** the files listed so far: what the person ticked and unticked among them stays */
  const listed = useRef(new Set<string>())
  madePaths.current = new Set(made.map((row) => row.path))

  useEffect(() => {
    let gone = false
    setFailed(false)
    void (async () => {
      try {
        const found = (await window.projectBundleApi?.pickable({ projectId })) ?? []
        if (gone) return
        setDocuments(found)
        const known = listed.current
        listed.current = new Set(found.map((each) => each.path))
        const fresh = found.filter(
          (each) => !known.has(each.path) && (each.picked || madePaths.current.has(each.path)),
        )
        setTicked(
          (last) =>
            new Set([
              ...[...last].filter((path) => listed.current.has(path)),
              ...fresh.map((each) => each.path),
            ]),
        )
      } catch {
        if (!gone) setFailed(true)
      }
    })()
    return () => {
      gone = true
    }
  }, [projectId, asOf, asked])

  const tick = (path: string): void =>
    setTicked((last) => {
      const next = new Set(last)
      if (!next.delete(path)) next.add(path)
      return next
    })

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    if (busy || !documents || ticked.size === 0) return
    // a file that was never picked stays undecided: editing it here can still make it one of them
    const changes = documents.flatMap(({ path }) => {
      const role = ticked.has(path) ? ('made' as const) : ('reference' as const)
      return ticked.has(path) === madePaths.current.has(path) ? [] : [{ path, role }]
    })
    if (changes.length === 0) return onDone(false)
    setBusy(true)
    setProblem(null)
    try {
      const done = await window.projectBundleApi?.setRoles({ projectId, documents: changes })
      if (done?.status === 'ok') return onDone(true)
      setProblem(doneText(shell, done?.status))
    } catch {
      setProblem(shell('failed'))
    }
    setBusy(false)
  }

  return (
    <form className="project-view" onSubmit={(event) => void submit(event)}>
      <div>
        <ViewHead title={tx('pickTitle')} quiet={first} />
        <p className="project-lead">{tx('pickLead')}</p>
      </div>
      {failed ? (
        <p className="project-notice" role="alert">
          <span>{shell('readFailed')}</span>
          <button
            type="button"
            className="project-button"
            onClick={() => setAsked((count) => count + 1)}
          >
            {shell('tryAgain')}
          </button>
        </p>
      ) : !documents ? (
        <p className="project-lead" role="status">
          {tx('pickReading')}
        </p>
      ) : documents.length === 0 ? (
        <p className="project-lead">{tx('pickNone')}</p>
      ) : (
        <PickList label={tx('pickTitle')} files={documents} ticked={ticked} onTick={tick} />
      )}
      {problem && (
        <p className="project-notice" role="alert">
          {problem}
        </p>
      )}
      <div className="project-view-foot">
        <p>{tx('pickLater')}</p>
        <button type="button" className="project-button is-large" onClick={() => onDone(false)}>
          {tx(first ? 'pickSkip' : 'pickCancel')}
        </button>
        {!!documents?.length && (
          <button
            type="submit"
            className="project-button is-large is-primary"
            disabled={busy || ticked.size === 0}
          >
            {tx('pickDone', { count: ticked.size })}
          </button>
        )}
      </div>
    </form>
  )
}
