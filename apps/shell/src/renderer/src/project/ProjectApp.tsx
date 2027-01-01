import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import type { ProjectId, ProjectListItem } from '@genoffice/project-store'
import type { PlannedDocument } from '@genoffice/project-store/work-api'
import { useAiFeaturesOn } from '../ai-features'
import { useI18n } from '../locale'
import { projectTabText, useProjectTabText } from '../i18n/project-tab'
import { projectsText } from '../i18n/strings-projects'
import { AlignView } from './AlignView'
import { ChangesView } from './ChangesView'
import { DocumentsView } from './DocumentsView'
import { FirstPick } from './FirstPick'
import { focusSpot, rowMain, spotOf, useKeptFocus } from './focus'
import { ProjectAiProvider } from './project-ai'
import { ProjectAiPanel } from './ProjectAiPanel'
import { ProjectHead } from './ProjectHead'
import { ProjectSettings } from './ProjectSettings'
import { SuggestionsView } from './SuggestionsView'
import { useBundle } from './use-bundle'
import type { ProjectView } from './views'
import { DraftView } from './work/DraftView'
import { PlanView } from './work/PlanView'
import { QuestionView } from './work/QuestionView'
import { useWork } from './work/use-work'
import './project.css'

/**
 * What the tab knows of its project: `reading` until main answered the first
 * time, null when the project is not in the list any more. A project whose
 * folder is gone is there, with `missing` set.
 */
export type TabProject = 'reading' | ProjectListItem | null

/** Follows the project's row of the list: a new name, a removal, its folder lost or found */
export function useTabProject(projectId: ProjectId): TabProject {
  const [project, setProject] = useState<TabProject>('reading')
  useEffect(() => {
    const api = window.projectFolderApi
    if (!api) {
      setProject(null)
      return
    }
    let newest = 0
    const read = (): void => {
      const asked = ++newest
      // main answers a project's tab with that project only
      void api.listProjects().then(
        (projects) => {
          if (asked === newest) setProject(projects.find((item) => item.id === projectId) ?? null)
        },
        () => {
          // the last answer stays on screen
        },
      )
    }
    read()
    const stop = api.onProjectChanged((event) => {
      if (event.projectId === projectId) read()
    })
    // a folder deleted or moved elsewhere sends no event
    window.addEventListener('focus', read)
    return () => {
      newest = -1
      stop()
      window.removeEventListener('focus', read)
    }
  }, [projectId])
  return project
}

/** The line of a document of the work: that of its file when that is listed and changed */
function workRow(node: HTMLElement | null, { base, how, id }: PlannedDocument): string {
  const ofFile = `document:${base}`
  return how === 'edit' && node && rowMain(node, ofFile) ? ofFile : `work:${id}`
}

/** The screen of a project's own tab */
export function ProjectApp({ projectId }: { projectId: ProjectId }): ReactElement {
  const { lang } = useI18n()
  const project = useTabProject(projectId)
  if (project === 'reading') return <div className="boot" />
  if (!project) {
    return (
      <p className="project-notice" role="status">
        {projectTabText(lang, 'settings', 'gone')}
      </p>
    )
  }
  return (
    <ProjectAiProvider key={projectId}>
      <ProjectScreen project={project} />
    </ProjectAiProvider>
  )
}

function ProjectScreen({ project }: { project: ProjectListItem }): ReactElement {
  const { lang } = useI18n()
  const tx = useProjectTabText('shell')
  const aiOn = useAiFeaturesOn()
  const { snapshot, state, reload } = useBundle(project.id)
  const work = useWork(project.id)
  const [view, setView] = useState<ProjectView>({ kind: 'documents' })
  /** the settings as last asked for: once opened they stay, with what was typed in them */
  const [settings, setSettings] = useState<Extract<ProjectView, { kind: 'settings' }> | null>(null)
  /** the draft of the instructions was opened: it stays, with what was ticked in it */
  const [hasDraft, setHasDraft] = useState(false)
  /** a view asked for again starts anew: a result it still shows is about other places */
  const [asked, setAsked] = useState(0)
  /** the person left the first picking; it can be opened again */
  const [skipped, setSkipped] = useState(false)
  const main = useRef<HTMLElement>(null)
  const { onFocus } = useKeptFocus(main)

  const missing = project.missing || state === 'missing'
  const mayPick = !!snapshot && !snapshot.newer && !snapshot.unwritable
  const plan = work.snapshot?.plan ?? null
  // there is something to look at before any document was picked
  const hasWork =
    !!plan || (work.snapshot?.documents.length ?? 0) > 0 || (work.snapshot?.dropped ?? 0) > 0
  const firstPick =
    view.kind === 'documents' && !!snapshot?.firstTime && !skipped && mayPick && !hasWork
  // the plan was started or thrown away, or AI was turned off
  const isOver =
    (view.kind === 'plan' && work.isRead && !plan) ||
    ((view.kind === 'plan' || view.kind === 'question' || view.kind === 'draft') && !aiOn)
  const shown = firstPick ? 'pick' : isOver ? 'documents' : view.kind

  /** where the person was in the documents when another view opened */
  const left = useRef<{ spot: Parameters<typeof focusSpot>[1]; scroll: number } | null>(null)
  const covered = useRef(false)
  covered.current = view.kind !== 'documents'
  const show = useCallback((next: ProjectView): void => {
    if (!covered.current && next.kind !== 'documents') {
      left.current = {
        spot: spotOf(document.activeElement),
        scroll: main.current?.scrollTop ?? 0,
      }
    }
    setView(next)
    setAsked((count) => count + 1)
    if (next.kind === 'draft') setHasDraft(true)
    if (next.kind === 'settings') {
      setSettings((last) => ({ ...next, section: next.section ?? last?.section }))
    }
  }, [])
  const back = useCallback((): void => {
    if (shown === 'pick') setSkipped(true)
    setView({ kind: 'documents' })
  }, [shown])

  const lastPlan = useRef(plan)
  useLayoutEffect(() => {
    if (!isOver) return
    setView({ kind: 'documents' })
    const node = main.current
    const active = document.activeElement
    // it closed without the person, who is typing beside it
    if (active !== document.body && !node?.contains(active)) {
      left.current = { spot: { element: active as HTMLElement, row: undefined }, scroll: 0 }
      return
    }
    // where the documents of the plan stand now that it was started
    const begun = lastPlan.current?.documents.find(({ id }) =>
      work.snapshot?.documents.some((each) => each.id === id),
    )
    if (begun) left.current = { spot: { row: workRow(node, begun) }, scroll: 0 }
  }, [isOver, work.snapshot])
  useLayoutEffect(() => {
    if (plan) lastPlan.current = plan
  }, [plan])

  const before = useRef(shown)
  useLayoutEffect(() => {
    if (before.current === shown) return
    before.current = shown
    const node = main.current
    if (!node) return
    if (shown !== 'documents') {
      node.scrollTop = 0
      return
    }
    const place = left.current
    left.current = null
    node.scrollTop = place?.scroll ?? 0
    focusSpot(node, place?.spot ?? null)
  }, [shown])

  useEffect(
    () =>
      window.projectBundleApi?.onShowView((event) => {
        if (event.projectId !== project.id) return
        show(
          event.view === 'changes' ? { kind: 'changes', path: event.path } : { kind: event.view },
        )
      }),
    [project.id, show],
  )

  // a plan the AI just made opens by itself over the documents, and nowhere else
  const knownPlan = useRef<string | null | undefined>(undefined)
  /** undefined until it was read whether there is one */
  const planId = work.snapshot ? (plan?.id ?? null) : undefined
  const watches = useRef(false)
  watches.current = view.kind === 'documents' && aiOn
  useEffect(() => {
    if (planId === undefined) return
    const isNew = !!planId && knownPlan.current !== undefined && knownPlan.current !== planId
    knownPlan.current = planId
    if (!isNew || !watches.current || document.visibilityState !== 'visible') return
    const active = document.activeElement
    const isInside = !!main.current?.contains(active)
    if (isInside && active?.matches('input, select, textarea')) return
    show({ kind: 'plan', quiet: !isInside && active !== document.body })
  }, [planId, show])

  const { reload: reloadWork } = work
  useEffect(
    () =>
      window.projectWorkApi?.onShowWork(({ projectId, view: wanted, id }) => {
        if (projectId !== project.id) return
        if (wanted === 'question' && id !== undefined) show({ kind: 'question', id })
        // the plan may be newer than what was read last
        else if (wanted === 'plan') void reloadWork().then(() => show({ kind: 'plan' }))
        else show({ kind: 'documents' })
      }),
    [project.id, show, reloadWork],
  )

  // an editor's "[View]" or its picker: a section of the settings, else the documents
  useEffect(
    () =>
      window.projectFolderApi?.onOpenProjectScreen?.(({ projectId, section }) => {
        if (projectId === project.id) {
          show(section ? { kind: 'settings', section } : { kind: 'documents' })
        }
      }),
    [project.id, show],
  )

  useEffect(() => {
    if (shown === 'documents') return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      // the AI panel has its own use for the key
      if (event.target instanceof Element && event.target.closest('.project-ai')) return
      back()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [shown, back])

  // both are waited for: a project with work does not begin with the first picking
  const viewProps = snapshot &&
    work.isRead && { projectId: project.id, snapshot, onBack: back, onShow: show }
  return (
    <div className="project-tab">
      {aiOn && <ProjectAiPanel project={project} work={work} onShow={show} />}
      <main ref={main} className="project-main" tabIndex={-1} onFocus={onFocus}>
        <ProjectHead project={project} onShow={show} />
        <div className="project-column">
          {settings && (
            <ProjectSettings
              project={project}
              work={work}
              section={settings.section ?? 'general'}
              active={view.kind === 'settings'}
              request={settings}
              added={settings.added}
              onBack={back}
              onShow={show}
            />
          )}
          {view.kind !== 'settings' && missing && (
            <p className="project-notice" role="status">
              {projectsText(lang, 'missingNote')}
            </p>
          )}
          {view.kind !== 'settings' && !missing && state === 'failed' && (
            <p className="project-notice" role="alert">
              <span>{tx('readFailed')}</span>
              <button type="button" className="project-button" onClick={() => void reload()}>
                {tx('tryAgain')}
              </button>
            </p>
          )}
          {hasDraft && aiOn && !missing && (
            <DraftView
              projectId={project.id}
              active={shown === 'draft'}
              onBack={back}
              onShow={show}
            />
          )}
          {viewProps && !missing && (
            <>
              {shown === 'pick' && (
                <FirstPick
                  projectId={project.id}
                  asOf={viewProps.snapshot}
                  made={viewProps.snapshot.made}
                  first={firstPick}
                  onDone={(changed) => {
                    if (changed) void reload().then(back)
                    else back()
                  }}
                />
              )}
              {view.kind === 'align' && (
                <AlignView key={asked} {...viewProps} shared={view.shared} path={view.path} />
              )}
              {view.kind === 'changes' && (
                <ChangesView key={view.path} {...viewProps} path={view.path} />
              )}
              {view.kind === 'suggest' && <SuggestionsView {...viewProps} />}
              {shown === 'plan' && plan && (
                <PlanView
                  key={plan.id}
                  projectId={project.id}
                  plan={plan}
                  work={work}
                  shared={viewProps.snapshot.shared}
                  quiet={view.kind === 'plan' && !!view.quiet}
                  onBack={back}
                />
              )}
              {shown === 'question' && view.kind === 'question' && (
                <QuestionView
                  key={view.id}
                  projectId={project.id}
                  id={view.id}
                  work={work}
                  onBack={back}
                />
              )}
              <div hidden={shown !== 'documents'}>
                <DocumentsView
                  projectId={project.id}
                  snapshot={viewProps.snapshot}
                  work={work}
                  active={shown === 'documents'}
                  aiOn={aiOn}
                  reload={reload}
                  onShow={show}
                />
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  )
}
