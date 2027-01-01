import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PROJECT_BUNDLE_EVENTS } from '@genoffice/project-store/bundle-api'
import {
  createProjectWorkspace,
  isInProjectFolder,
  type ProjectWorkspaceDeps,
} from '../src/main/projects/project-workspace'

const ROOTS: Record<string, string> = { p1: join('C:', 'work', 'sports'), p2: join('C:', 'trip') }

function setup() {
  const open: string[] = []
  const sent: Array<{ target: number; channel: string; payload: unknown }> = []
  const names: Record<string, string> = { p1: 'Sports day', p2: 'Trip' }
  const titles: Record<string, string> = {}
  const gone = new Set<number>()
  const deps: ProjectWorkspaceDeps = {
    guide: {
      projectRoot: (id) => ROOTS[id] ?? null,
      getProject: async (id) => (names[id] ? { name: names[id] } : null),
    },
    openTab: vi.fn((id: string, title: string) => {
      if (!open.includes(id)) {
        open.push(id)
        titles[id] = title
      }
      return open.indexOf(id) + 10
    }),
    tabs: () => open,
    setTitle: (id, title) => {
      titles[id] = title
    },
    send: (target, channel, payload) => {
      if (gone.has(target)) return false
      sent.push({ target, channel, payload })
      return true
    },
  }
  return { workspace: createProjectWorkspace(deps), deps, sent, names, titles, gone }
}

let t: ReturnType<typeof setup>
beforeEach(() => {
  t = setup()
})

const shown = (target: number, projectId: string, view: string) => ({
  target,
  channel: PROJECT_BUNDLE_EVENTS.onShowView,
  payload: { projectId, view },
})

describe('opening a project from elsewhere', () => {
  it('opens its tab at once and then gives it the project’s name', async () => {
    expect(t.workspace.open('p1')).toEqual({ status: 'ok' })
    expect(t.titles.p1).toBe('sports')
    await vi.waitFor(() => expect(t.titles.p1).toBe('Sports day'))
    expect(t.sent).toEqual([])
  })

  it('opens nothing for a project that is not in the list', () => {
    expect(t.workspace.open('p9')).toEqual({ status: 'missing' })
    expect(t.workspace.open('../p1', 'align')).toEqual({ status: 'missing' })
    expect(t.deps.openTab).not.toHaveBeenCalled()
  })

  it('answers with the tab’s page for whoever has something else to tell it', () => {
    expect(t.workspace.openPage('p1')).toBe(10)
    expect(t.workspace.openPage('p9')).toBeNull()
    expect(t.sent).toEqual([])
  })

  it('holds the view until the page has asked for its project, and only the latest', () => {
    t.workspace.open('p1', 'documents')
    t.workspace.open('p1', 'align')
    expect(t.sent).toEqual([])
    t.workspace.listens(10)
    expect(t.sent).toEqual([shown(10, 'p1', 'align')])
    t.workspace.listens(10)
    expect(t.sent).toHaveLength(1)
  })

  it('tells an open tab right away, and no other project’s tab', () => {
    t.workspace.open('p1')
    t.workspace.open('p2')
    t.workspace.listens(10)
    t.workspace.listens(11)
    t.workspace.open('p2', 'settings')
    expect(t.sent).toEqual([shown(11, 'p2', 'settings')])
  })

  it('names the document whose changes are to be shown', () => {
    t.workspace.open('p1', { view: 'changes', path: 'plan.docx' })
    t.workspace.listens(10)
    expect(t.sent).toEqual([
      {
        ...shown(10, 'p1', 'changes'),
        payload: { projectId: 'p1', view: 'changes', path: 'plan.docx' },
      },
    ])
  })

  it('waits again while the page loads anew, and forgets a page that is gone', () => {
    t.workspace.open('p1')
    t.workspace.listens(10)
    t.workspace.reset(10)
    t.workspace.open('p1', 'align')
    expect(t.sent).toEqual([])
    t.workspace.reset(10)
    t.workspace.listens(10)
    expect(t.sent).toEqual([shown(10, 'p1', 'align')])
    t.workspace.reset(10)
    t.workspace.open('p1', 'settings')
    t.workspace.forget(10)
    t.workspace.listens(10)
    expect(t.sent).toHaveLength(1)
  })
})

describe('the tab’s title', () => {
  it('follows a new name, for the named project or for all that are open', async () => {
    t.workspace.open('p1')
    t.workspace.open('p2')
    await t.workspace.refreshTitles()
    expect(t.titles).toEqual({ p1: 'Sports day', p2: 'Trip' })
    t.names.p1 = 'Spring sports day'
    t.names.p2 = 'Bus trip'
    await t.workspace.refreshTitles('p1')
    expect(t.titles).toEqual({ p1: 'Spring sports day', p2: 'Trip' })
  })

  it('stays when the project left the list', async () => {
    t.workspace.open('p1')
    await t.workspace.refreshTitles()
    delete t.names.p1
    await t.workspace.refreshTitles()
    expect(t.titles.p1).toBe('Sports day')
  })
})

describe('a file of the project', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'project-workspace-'))
    mkdirSync(join(dir, 'project', 'sub'), { recursive: true })
    mkdirSync(join(dir, 'elsewhere'))
    writeFileSync(join(dir, 'project', 'sub', 'plan.md'), 'plan')
    writeFileSync(join(dir, 'elsewhere', 'secret.md'), 'secret')
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('is below its folder, also when the path is spelled another way', () => {
    const root = join(dir, 'project')
    expect(isInProjectFolder(root, join(root, 'sub', 'plan.md'))).toBe(true)
    expect(isInProjectFolder(root, `${root}/sub/../sub/plan.md`)).toBe(true)
    expect(isInProjectFolder(root, root)).toBe(false)
    expect(isInProjectFolder(root, `${root}/../elsewhere/secret.md`)).toBe(false)
    expect(isInProjectFolder(null, join(root, 'sub', 'plan.md'))).toBe(false)
  })

  it('is not one a link in the folder leads out to', () => {
    const root = join(dir, 'project')
    symlinkSync(join(dir, 'elsewhere'), join(root, 'link'), 'junction')
    expect(isInProjectFolder(root, join(root, 'link', 'secret.md'))).toBe(false)
  })
})
