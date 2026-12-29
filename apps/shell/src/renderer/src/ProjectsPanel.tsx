import { useEffect, useState } from 'react'
import type { Params } from '@genoffice/i18n'
import type {
  AddFolderResult,
  CreateProjectResult,
  ProjectFolderApi,
  ProjectId,
  ProjectListItem,
} from '@genoffice/project-store'
import {
  ProjectProblemLine,
  projectAddProblem,
  projectPanelText,
  projectPickerItems,
  type ProjectPanelStringKey,
  type ProjectProblem,
} from '@genoffice/ui'
import { useI18n } from './locale'
import { projectsText, type ProjectsStringKey } from './i18n/strings-projects'
import { NoteLine, type Note } from './project/note-line'
import { useProjectCounts } from './project-counts'
import './projects-panel.css'

/**
 * Home's list of projects (decisions 0088 and 0287): pinned and recent ones,
 * "new project" and "add folder". A project opens in a tab of its own. Every
 * action goes through the bridges; main decides where folders are written and
 * asks the trust question itself.
 *
 * The picker's hover actions (pin, open folder, remove from list) are plain
 * buttons on each row here, so they are reachable from the keyboard.
 */

const IS_MAC = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)

/** Where "<name>" is created under the default parent folder, for display */
function createLocation(parent: string, name: string): string {
  const base = parent.trim()
  if (!base) return ''
  const separator = base.includes('\\') || !base.includes('/') ? '\\' : '/'
  const trimmed = /[\\/]$/.test(base) && base.length > 1 ? base.slice(0, -1) : base
  return `${trimmed}${trimmed.endsWith(separator) ? '' : separator}${name.normalize('NFC').trim()}`
}

export interface ProjectsPanelProps {
  /** the project folder bridge; defaults to `window.projectFolderApi` */
  bridge?: ProjectFolderApi | null
  /** home is in front: what the last alignments left is asked again */
  active?: boolean
}

export function ProjectsPanel({ active = true, ...props }: ProjectsPanelProps) {
  const { lang } = useI18n()
  const countOf = useProjectCounts(active)
  const bridge = props.bridge !== undefined ? props.bridge : (window.projectFolderApi ?? null)
  const [projects, setProjects] = useState<ProjectListItem[] | null>(null)
  const [note, setNote] = useState<Note | null>(null)
  /** a folder refused or a project not made, and why (spec 5.1) */
  const [problem, setProblem] = useState<ProjectProblem | null>(null)
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [parentFolder, setParentFolder] = useState('')
  const [busy, setBusy] = useState(false)
  const s = (key: ProjectsStringKey, params?: Params) => projectsText(lang, key, params)
  const p = (key: ProjectPanelStringKey, params?: Params) => projectPanelText(lang, key, params)

  const refresh = async (): Promise<void> => {
    if (!bridge) return
    try {
      setProjects(await bridge.listProjects())
    } catch {
      setProjects([])
      setNote({ from: 'screen', key: 'loadFailed', tone: 'warning' })
    }
  }

  useEffect(() => {
    void refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per mount
  }, [])

  // a rename, pin or removal made in another window shows in the list
  useEffect(
    () =>
      bridge?.onProjectChanged?.((event) => {
        if (event.part === 'settings') void refresh()
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one subscription per mount
    [],
  )

  const openProject = async (id: ProjectId): Promise<void> => {
    let status
    try {
      status = (await window.projectBundleApi?.openWorkspace({ projectId: id }))?.status
    } catch {
      status = undefined
    }
    if (status !== 'ok') setNote({ from: 'screen', key: 'actionFailed', tone: 'warning' })
  }

  /** what an add-folder style result does on the list screen */
  const afterAdd = async (result: AddFolderResult | CreateProjectResult): Promise<void> => {
    setProblem(projectAddProblem(result))
    switch (result.status) {
      case 'added':
        await refresh()
        // read when the person comes back to the list: the project's tab is in front now
        if (result.identity === 'existing') setNote({ from: 'panel', key: 'alreadyListed' })
        else if (result.notices.some((notice) => notice.kind === 'sync-folder')) {
          setNote({ from: 'panel', key: 'syncFolder' })
        }
        await openProject(result.project.id)
        return
      case 'created':
        setCreating(false)
        setNewName('')
        await refresh()
        await openProject(result.project.id)
        return
      default:
        // cancelled says nothing; the rest is the problem line set above
        return
    }
  }

  const run = async (action: () => Promise<void>): Promise<void> => {
    if (busy) return
    setBusy(true)
    try {
      await action()
    } catch {
      setNote({ from: 'screen', key: 'actionFailed', tone: 'warning' })
    } finally {
      setBusy(false)
    }
  }

  const startCreate = () => {
    setNote(null)
    setProblem(null)
    setCreating(true)
    if (!bridge) return
    void bridge
      .getDefaultParentFolder()
      .then(setParentFolder)
      .catch(() => setParentFolder(''))
  }

  const create = (otherPlace: boolean) => {
    const name = newName.normalize('NFC').trim()
    if (!bridge || !name) return
    setNote(null)
    setProblem(null)
    void run(async () => {
      await afterAdd(await bridge.createProject(otherPlace ? { name, otherPlace: true } : { name }))
    })
  }

  const addFolder = () => {
    if (!bridge) return
    setNote(null)
    setProblem(null)
    void run(async () => afterAdd(await bridge.addFolder()))
  }

  const relocate = (id: ProjectId) => {
    if (!bridge) return
    setNote(null)
    setProblem(null)
    void run(async () => afterAdd(await bridge.relocateProject({ projectId: id })))
  }

  const setPinned = (id: ProjectId, pinned: boolean) => {
    if (!bridge) return
    void run(async () => {
      await bridge.setPinned({ projectId: id, pinned })
      await refresh()
    })
  }

  const removeFromList = (id: ProjectId) => {
    if (!bridge) return
    void run(async () => {
      await bridge.removeFromList({ projectId: id })
      await refresh()
    })
  }

  const openFolder = (id: ProjectId) => {
    if (!bridge) return
    void bridge.openInFileManager({ projectId: id }).catch(() => undefined)
  }

  if (!bridge) return <main className="content projects-panel" />

  const problemLine = problem && (
    <ProjectProblemLine lang={lang} problem={problem} onDismiss={() => setProblem(null)} />
  )

  const rows = projectPickerItems(projects ?? [], '', lang).flatMap((item) =>
    item.kind === 'project' ? [item] : [],
  )
  const pinnedRows = rows.filter((row) => row.group === 'pinned')
  const recentRows = rows.filter((row) => row.group === 'recent')
  const location = createLocation(parentFolder, newName)

  const renderRow = (project: ProjectListItem) => (
    <li key={project.id} className="projects-row" data-project-id={project.id}>
      <button
        type="button"
        className={`projects-row-main${project.missing ? ' is-missing' : ''}`}
        title={project.missing ? p('folderMissingTitle') : project.path}
        onClick={() => {
          setNote(null)
          if (project.missing) relocate(project.id)
          else void openProject(project.id)
        }}
      >
        <span className="projects-row-name">{project.name}</span>
        <span className="projects-row-path">{project.path}</span>
        {countOf(project.id) && <span className="projects-row-count">{countOf(project.id)}</span>}
        {project.missing && <span className="projects-mark">{p('folderMissing')}</span>}
        {project.unwritable && (
          <span className="projects-mark is-warning">{p('unwritableMark')}</span>
        )}
      </button>
      <div className="projects-row-actions">
        <button
          type="button"
          className="projects-small"
          aria-label={`${project.pinned ? p('unpin') : p('pin')}: ${project.name}`}
          onClick={() => setPinned(project.id, !project.pinned)}
        >
          {project.pinned ? p('unpin') : p('pin')}
        </button>
        {!project.missing && (
          <button
            type="button"
            className="projects-small"
            aria-label={`${IS_MAC ? s('openInFinder') : s('openInExplorer')}: ${project.name}`}
            onClick={() => openFolder(project.id)}
          >
            {IS_MAC ? s('openInFinder') : s('openInExplorer')}
          </button>
        )}
        <button
          type="button"
          className="projects-small"
          title={p('removeFromListTitle')}
          aria-label={`${p('removeFromList')}: ${project.name}`}
          onClick={() => removeFromList(project.id)}
        >
          {p('removeFromList')}
        </button>
      </div>
    </li>
  )

  return (
    <main className="content projects-panel">
      <div className="projects-head">
        <h2 className="projects-title">{s('navProjects')}</h2>
      </div>
      <p className="projects-desc">{s('intro')}</p>
      <div className="projects-toolbar">
        <button type="button" className="projects-primary" onClick={startCreate}>
          {p('newProject')}
        </button>
        <button type="button" className="projects-ghost" disabled={busy} onClick={addFolder}>
          {s('addExistingFolder')}
        </button>
      </div>
      {creating && (
        <form
          className="projects-create"
          onSubmit={(event) => {
            event.preventDefault()
            create(false)
          }}
        >
          <label className="projects-field">
            <span className="projects-field-label">{s('newNameLabel')}</span>
            <input
              autoFocus
              value={newName}
              placeholder={p('newProjectNameHint')}
              onChange={(event) => setNewName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault()
                  setCreating(false)
                }
              }}
            />
          </label>
          {location && newName.trim() && (
            <p className="projects-location">{p('createLocation', { path: location })}</p>
          )}
          <div className="projects-buttons">
            <button type="submit" className="projects-primary" disabled={busy || !newName.trim()}>
              {s('create')}
            </button>
            <button
              type="button"
              className="projects-ghost"
              disabled={busy || !newName.trim()}
              onClick={() => create(true)}
            >
              {p('createElsewhere')}
            </button>
            <button type="button" className="projects-ghost" onClick={() => setCreating(false)}>
              {s('cancel')}
            </button>
          </div>
        </form>
      )}
      {note && (
        <NoteLine
          className={`projects-note${note.tone === 'warning' ? ' is-warning' : ''}`}
          lang={lang}
          note={note}
        />
      )}
      {problemLine}
      {projects !== null && rows.length === 0 && <p className="projects-empty">{s('emptyHint')}</p>}
      {pinnedRows.length > 0 && (
        <section className="projects-group" aria-label={p('groupPinned')}>
          <h3 className="projects-group-title">{p('groupPinned')}</h3>
          <ul className="projects-list">{pinnedRows.map((row) => renderRow(row.project))}</ul>
        </section>
      )}
      {recentRows.length > 0 && (
        <section className="projects-group" aria-label={p('groupRecent')}>
          <h3 className="projects-group-title">{p('groupRecent')}</h3>
          <ul className="projects-list">{recentRows.map((row) => renderRow(row.project))}</ul>
        </section>
      )}
    </main>
  )
}
