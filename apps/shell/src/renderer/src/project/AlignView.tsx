import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react'
import type {
  AlignedDocument,
  AlignPreview,
  AlignResult as AlignAnswer,
  BundleDone,
} from '@genoffice/project-store/bundle-api'
import { useAiFeaturesOn } from '../ai-features'
import { useProjectTabText } from '../i18n/project-tab'
import {
  choicesOf,
  flipDocument,
  flipPlace,
  leftOutOf,
  NO_TICKING,
  shownDocuments,
  ticksOf,
  type ShownDocument,
} from './align-ticks'
import { AlignClosing } from './AlignClosing'
import { AlignDocument } from './AlignDocument'
import { AlignResult, useResultText } from './AlignResult'
import { nameOf } from './document-path'
import { doneText } from './done-text'
import { useOpenDocument } from './open-document'
import { REFUSALS } from './refusal'
import { RefusalStep } from './RefusalStep'
import { ShortQuestion } from './ShortQuestion'
import { useAnswer, useShown } from './use-answer'
import { useNextFocus } from './use-next-focus'
import { MessageLine, useMessage } from './view-message'
import { ViewHead } from './ViewHead'
import type { BundleViewProps } from './views'
import './align.css'

export interface AlignViewProps extends BundleViewProps {
  /** only the places of these shared items (ids) */
  shared?: string[]
  /** only the places of this document */
  path?: string
}

interface Result {
  documents: readonly AlignedDocument[]
  /** the preview on screen when the answer came: what it shows is from before the alignment */
  over: AlignPreview
}

/** The places where documents still hold an old value */
export function AlignView(props: AlignViewProps): ReactElement {
  const { projectId, snapshot, shared, path, onBack } = props
  const tx = useProjectTabText('align')
  const texts = useProjectTabText('documents')
  const shell = useProjectTabText('shell')
  const resultText = useResultText()
  const aiOn = useAiFeaturesOn()
  const readOnly = snapshot.newer || snapshot.unwritable

  const box = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const isShown = useShown()
  const focusNext = useNextFocus(box)
  const said = useMessage()
  const { tell, clear } = said
  const open = useOpenDocument(projectId, said)

  const {
    answer: preview,
    failed,
    load,
    drop,
  } = useAnswer<AlignPreview>(async () => {
    const found = await window.projectBundleApi?.preview({
      projectId,
      ...(shared && { shared }),
      ...(path !== undefined && { path }),
    })
    if (found?.status !== 'ok') throw new Error('no preview')
    return found
  }, snapshot)

  const [ticking, setTicking] = useState(NO_TICKING)
  const [aligning, setAligning] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  /** an action on its way: a second click is not a second one */
  const busy = useRef(false)

  const documents = useMemo(() => shownDocuments(preview?.documents ?? []), [preview])
  const ticks = useMemo(() => ticksOf(documents, ticking), [documents, ticking])
  const names = useMemo(
    () => new Map(snapshot.shared.map((row) => [row.id, row.name])),
    [snapshot.shared],
  )
  const count = documents.reduce((sum, each) => sum + each.places.length, 0)
  const leftOut = useMemo(() => leftOutOf(documents, ticks), [documents, ticks])
  const isBefore = result !== null && result.over === preview
  const showsPlaces = preview !== undefined && !isBefore
  const isReference = snapshot.reference.some((row) => row.path === path)
  /** nothing was found because the document is gone, or not aligned any more */
  const isGone =
    path !== undefined &&
    count === 0 &&
    !snapshot.counting &&
    !snapshot.made.some((row) => row.path === path) &&
    !preview?.unread.some((each) => each.path === path)

  // the rows keep their handlers, so that a tick draws one row and not all of them
  const now = useRef({ documents, ticking, preview })
  now.current = { documents, ticking, preview }

  const change = useCallback(
    (document: ShownDocument | undefined, flip: (document: ShownDocument) => typeof ticking) => {
      if (!document || busy.current) return
      const next = flip(document)
      setTicking(next)
      if (next.released.size > 0) tell({ text: tx('released'), quiet: true })
    },
    [tell, tx],
  )
  const onFlip = useCallback(
    (key: string) => {
      const { documents: shown, ticking: last } = now.current
      const document = shown.find(({ places }) => places.some((each) => each.key === key))
      change(document, (each) => flipPlace(each, last, key))
    },
    [change],
  )
  const onFlipDocument = useCallback(
    (name: string) => {
      const { documents: shown, ticking: last } = now.current
      change(
        shown.find((each) => each.path === name),
        (each) => flipDocument(each, last),
      )
    },
    [change],
  )

  /** Changes what is remembered of the places, then reads them again */
  const remember = useCallback(
    async (call: () => Promise<BundleDone | undefined>): Promise<void> => {
      if (busy.current) return
      busy.current = true
      clear()
      let status: BundleDone['status'] | undefined
      try {
        status = (await call())?.status
      } catch {
        status = undefined
      }
      if (isShown.current) {
        if (status !== 'ok') tell({ text: doneText(shell, status) })
        // a refusal too can mean that the screen is behind
        await load()
      }
      busy.current = false
    },
    [clear, isShown, load, shell, tell],
  )

  const onKeep = useCallback(
    (key: string) => {
      const { documents: shown, preview: seen } = now.current
      const document = shown.find(({ places }) => places.some((each) => each.key === key))
      if (!document || !seen) return
      const at = document.places.findIndex((each) => each.key === key)
      const { place } = document.places[at]!
      const beside = [document.places[at + 1], document.places[at - 1]]
      focusNext(beside.flatMap((each) => (each ? `place:${each.key}` : [])))
      void remember(async () =>
        window.projectBundleApi?.keep({
          projectId,
          previewId: seen.previewId,
          placeIds: [place.id],
        }),
      )
    },
    [focusNext, projectId, remember],
  )

  const onForgetKept = (name: string): void => {
    focusNext([`align:${name}`])
    void remember(async () => {
      // the number on screen counts the items shown, so nothing else is forgotten
      const only = shared ? shared.map((id) => ({ shared: id })) : [{}]
      let done: BundleDone | undefined
      for (const each of only) {
        done = await window.projectBundleApi?.forgetKept({ projectId, path: name, ...each })
        if (done?.status !== 'ok') return done
      }
      setTicking((last) => {
        const others = [...last.choices.values()].flatMap((each) =>
          each.path === name ? [] : each.path,
        )
        return choicesOf(last, new Set(others))
      })
      return done
    })
  }

  const align = async (): Promise<void> => {
    if (busy.current || !preview || ticks.size === 0) return
    busy.current = true
    clear()
    setAligning(true)
    const placeIds = documents.flatMap(({ places }) =>
      places.flatMap(({ key, place }) => (ticks.has(key) ? place.id : [])),
    )
    let answer: AlignAnswer | undefined
    try {
      answer = await window.projectBundleApi?.apply({
        projectId,
        previewId: preview.previewId,
        placeIds,
      })
    } catch {
      answer = undefined
    }
    // what was read before the documents were written does not count any more
    drop()
    if (answer?.status === 'ok') {
      const inScope = answer.documents.map((each) => ({
        ...each,
        left: {
          ...each.left,
          old: each.left.old.filter(({ sharedId }) => !shared || shared.includes(sharedId)),
        },
      }))
      const refused = inScope.flatMap((each) => (each.refused ? each.path : []))
      setTicking((last) => choicesOf(last, new Set(refused)))
      // another preview may have come while the documents were written
      setResult({ documents: inScope, over: now.current.preview ?? preview })
      if (isShown.current) tell({ text: resultText(inScope), quiet: true })
    }
    if (isShown.current) {
      await load()
      if (answer?.status !== 'ok') tell({ text: failure(answer?.status) })
    }
    setAligning(false)
    busy.current = false
  }

  const failure = (status: AlignAnswer['status'] | undefined): string => {
    if (status === 'busy' || status === 'stale') return tx(status)
    if (status === 'missing') return shell('failedMissing')
    // some documents may have been changed before it broke off
    return tx('broken')
  }

  // the button that had the focus went with the places it was for
  useLayoutEffect(() => {
    if (result && document.activeElement === document.body) heading.current?.focus()
  }, [result])

  const isRead = preview !== undefined
  useEffect(() => {
    if (isRead) tell({ text: tx('titleCount', { count }), quiet: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the first answer came
  }, [isRead])

  const again = (): void => void load()
  return (
    <div ref={box} className="project-view" aria-busy={aligning}>
      <div>
        <ViewHead
          title={showsPlaces && count > 0 ? tx('titleCount', { count }) : tx('title')}
          onBack={onBack}
        />
        {showsPlaces && count > 0 && !result && <p className="project-lead">{tx('lead')}</p>}
      </div>
      <MessageLine message={said.message} />
      {snapshot.newer && <p className="project-notice">{shell('newer')}</p>}
      {result && (
        <AlignResult documents={result.documents} heading={heading} onOpen={open} onAgain={again} />
      )}
      {!showsPlaces &&
        (failed ? (
          <p className="project-notice">
            <span>{result ? tx('lookFailed') : shell('readFailed')}</span>
            <button type="button" className="project-button" onClick={again}>
              {shell('tryAgain')}
            </button>
          </p>
        ) : (
          <p className="project-lead">{tx(result ? 'lookingAgain' : 'reading')}</p>
        ))}
      {showsPlaces && (
        <>
          {isGone ? (
            <p className="project-lead">{texts(isReference ? 'whyNotMade' : 'whyGone')}</p>
          ) : result || count === 0 ? (
            <AlignClosing
              aligned={result?.documents}
              preview={preview}
              shared={shared}
              path={path}
              names={names}
            />
          ) : (
            preview.references > 0 && (
              <p className="align-references">{tx('references', { count: preview.references })}</p>
            )
          )}
          {!readOnly &&
            preview.askShort.map(({ sharedId, short }) => (
              <ShortQuestion
                key={sharedId}
                projectId={projectId}
                sharedId={sharedId}
                short={short}
                onProblem={(text) => tell({ text, quiet: true })}
                onAnswered={() => {
                  const next = preview.askShort.find((each) => each.sharedId !== sharedId)
                  focusNext(next ? [`short:${next.sharedId}`] : [])
                  return load()
                }}
              />
            ))}
          {documents.length > 0 && (
            <div className="project-frame">
              {documents.map((each) => (
                <AlignDocument
                  key={each.path}
                  document={each}
                  ticks={ticks}
                  released={ticking.released}
                  names={names}
                  aiOn={aiOn}
                  onFlip={onFlip}
                  onFlipDocument={onFlipDocument}
                  onOpen={open}
                  onAgain={again}
                  onKeep={readOnly ? undefined : onKeep}
                  onForgetKept={readOnly ? undefined : onForgetKept}
                />
              ))}
            </div>
          )}
          {preview.unread.length > 0 && (
            <section aria-labelledby="align-unread">
              <h3 id="align-unread" className="align-result-head">
                {tx('unread')}
              </h3>
              <ul className="project-frame project-rows">
                {preview.unread.map(({ path: each, why }) => (
                  <li key={each} className="align-result">
                    <div className="align-result-text">
                      <strong title={each}>{nameOf(each)}</strong>
                      <p>{texts(REFUSALS[why].why)}</p>
                    </div>
                    <RefusalStep
                      why={why}
                      name={nameOf(each)}
                      onOpen={() => open(each)}
                      onAgain={again}
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {count > 0 && (
            <div className="project-view-foot align-foot">
              <p>
                {leftOut > 0 && !readOnly
                  ? tx('willKeep', { count: leftOut })
                  : tx(aiOn ? 'local' : 'localNoAi')}
              </p>
              <button type="button" className="project-button is-large" onClick={onBack}>
                {tx('later')}
              </button>
              <button
                type="button"
                className="project-button is-large is-primary"
                disabled={ticks.size === 0 || snapshot.newer}
                // stays in the tab order: what had the focus keeps it while it runs
                aria-disabled={aligning}
                onClick={() => void align()}
              >
                {aligning ? tx('aligning') : tx('align', { count: ticks.size })}
              </button>
            </div>
          )}
        </>
      )}
      {showsPlaces && count === 0 && (
        <div className="project-view-foot">
          <p>{tx(aiOn ? 'local' : 'localNoAi')}</p>
          <button type="button" className="project-button is-large" onClick={onBack}>
            {shell('back')}
          </button>
        </div>
      )}
    </div>
  )
}
