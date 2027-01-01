/** What a request from a project's own tab, and a run without a window, carry of the project */
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { setAppChoiceSource } from '@genoffice/electron-utils/app-choice'
import { withOffDocumentKinds } from '@genoffice/electron-utils/ai-create-guard'
import type { ProjectContextBundle } from '@genoffice/project-store'
import type { WorkState } from '@genoffice/project-store/work-api'
import {
  createProjectRun,
  panelProjectSkill,
  type PanelProjectSkillOptions,
  type ProjectSkillBridge,
} from '@genoffice/ui/project-skill'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { KbRunScopes } from '../src/main/knowledge-base'
import { documentsNow, shortList } from '../src/main/projects/overview'
import { createContextFiles } from '../src/main/projects/project-files'
import {
  ProjectGuide,
  type ContextAsking,
  type ProjectGuideDeps,
} from '../src/main/projects/project-guide'
import { ProjectFolderTools } from '../src/main/projects/project-tools'
import { ServiceWorld, TAB } from './helpers/bundle-service'

let world: ServiceWorld
beforeEach(() => {
  world = new ServiceWorld()
})
afterEach(() => {
  setAppChoiceSource(null)
  world.dispose()
})

const EDITOR: ContextAsking = { kind: 'pdf', docPath: null, hiding: false }

/** The project guide as the shell makes it, over the folder of the world */
function guideOf(more: Partial<ProjectGuideDeps> = {}): ProjectGuide {
  return new ProjectGuide({
    settingsPath: world.settingsPath,
    homeDir: join(world.base, 'home'),
    userData: world.userData,
    defaultParentDir: () => world.base,
    env: {},
    contextFiles: createContextFiles({
      resolveCloudOnly: async (paths) => new Map(paths.map((path) => [path, false])),
    }),
    sharedForAi: (project, asking) => world.service.sharedForAi(project, asking),
    ...more,
  })
}

/** Files of a real folder: many in a few places, the first one the last modified */
function fill(paths: readonly string[]): void {
  for (const [i, path] of paths.entries()) {
    const target = join(world.root, ...path.split('/'))
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, 'x')
    const at = 1_790_000_000 - i * 60
    utimesSync(target, at, at)
  }
}

async function ok(read: ReturnType<ProjectGuide['readContext']>): Promise<ProjectContextBundle> {
  const result = await read
  if (result.status !== 'ok') throw new Error(result.status)
  return result.context
}

const FIVE_HUNDRED = Array.from({ length: 500 }, (_, i) => {
  const folder = `${2020 + (i % 7)}년 자료/${1 + (i % 10)}월 회의`
  return `${folder}/${i}번째 회의에서 나눈 이야기.${i % 3 ? 'hwpx' : 'docx'}`
})

async function promptOf(
  context: ProjectContextBundle,
  options: Partial<PanelProjectSkillOptions> = {},
): Promise<string> {
  const run = createProjectRun({
    bridge: {
      readContext: async () => ({ status: 'ok', context }),
      openScope: async () => 's',
      closeScope: async () => {},
    } as Partial<ProjectSkillBridge> as ProjectSkillBridge,
    projectId: () => context.projectId,
  })!
  const [skill] = panelProjectSkill({ run, lang: () => 'ko', ...options })
  await run.prepare()
  return skill!.systemPrompt
}

describe('the short list', () => {
  const files = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ relPath: `d${i % 50}/${i}.hwp`, ext: 'hwp' }))

  it('is every file up to sixty, and beyond that the made ones with thirty others', () => {
    const none = () => false
    expect(shortList(files(60), none).files).toHaveLength(60)
    expect(shortList(files(60), none).overview).toMatchObject({ short: false, folders: [] })

    const all = files(61)
    const { files: listed, overview } = shortList(all, (path) => path.endsWith('/60.hwp'))
    expect(listed).toEqual([...all.slice(0, 30), all[60]])
    expect(overview).toMatchObject({ short: true, made: ['d10/60.hwp'] })
  })

  it('counts forty folders, the fullest first, and the project folder itself', () => {
    const { folders, foldersOmitted } = shortList(
      [...files(120), { relPath: 'a.docx', ext: 'docx' }],
      () => false,
    ).overview
    expect(folders).toHaveLength(40)
    expect(folders[0]).toEqual({ path: 'd0', files: 3 })
    expect(foldersOmitted).toBe(11)
    const few = Array.from({ length: 61 }, (_, i) => ({ relPath: `${i}.md`, ext: 'md' }))
    expect(shortList(few, () => false).overview.folders).toEqual([{ path: '', files: 61 }])
  })

  it('counts Hangul and Word documents over the whole project', () => {
    const all = ['a.hwp', 'b.hwpx', 'c.doc', 'd.docx', 'e.docx', 'f.pdf'].map((relPath) => ({
      relPath,
      ext: relPath.split('.')[1]!,
    }))
    expect(shortList(all, () => false).overview).toMatchObject({
      hangulDocuments: 2,
      wordDocuments: 3,
    })
  })
})

describe('the documents now', () => {
  const waiting: WorkState = { kind: 'waiting' }
  const keyOf = (path: string) => path.toLowerCase()

  it('are the handed ones and then the other made ones, each once', () => {
    const done: WorkState = { kind: 'done', path: 'Plan (2).hwpx', seen: false }
    const handed = [
      { name: 'Plan.hwpx', state: done },
      { name: 'Budget.xlsx', state: waiting },
    ]
    expect(documentsNow(['old.docx', 'plan (2).hwpx'], handed, () => true, keyOf)).toEqual([
      { path: 'plan (2).hwpx', work: done },
      { path: 'Budget.xlsx', work: waiting },
      { path: 'old.docx' },
    ])
  })

  it('has a document that is changed once, where it is', () => {
    const of = { how: 'edit', base: 'Sub/plan.docx', name: 'plan.docx' } as const
    const seen = { kind: 'done', path: 'sub/plan.docx', seen: false } as const
    const handed = [
      { name: 'plan.docx', state: seen },
      { ...of, state: waiting },
    ]
    expect(documentsNow(['sub/plan.docx'], handed, () => true, keyOf)).toEqual([
      { path: 'sub/plan.docx', work: waiting },
    ])
    expect(documentsNow([], [{ ...of, state: waiting }], (path) => path === 'x', keyOf)).toEqual([])
  })

  it('leave out what the project keeps from the AI', () => {
    const handed = [
      { name: 'secret.docx', state: waiting },
      { name: 'x.docx', state: { kind: 'done', path: 'secret/x.docx', seen: true } as const },
    ]
    const isVisible = (path: string) => !path.startsWith('secret')
    expect(documentsNow([], handed, isVisible, keyOf)).toEqual([])
  })
})

describe('a request from the project’s own tab', () => {
  it('is less than half as long with 500 files, and an editor’s stays as it was', async () => {
    fill(FIVE_HUNDRED)
    const made = FIVE_HUNDRED.slice(400, 408)
    world.writeBundle({
      documents: made.map((path) => ({ path, role: 'made', by: 'person' })),
    })
    await world.add()
    const guide = guideOf({ workNow: () => [{ name: '예산안.xlsx', state: { kind: 'waiting' } }] })

    const editor = await ok(guide.readContext(world.id, EDITOR))
    expect(editor.overview).toBeUndefined()
    expect(editor.files.map(({ relPath }) => relPath)).toEqual(FIVE_HUNDRED)

    const tab = await ok(guide.readContext(world.id, TAB, { overview: true }))
    expect(tab.files.map(({ relPath }) => relPath)).toEqual([...FIVE_HUNDRED.slice(0, 30), ...made])
    expect(tab.filesOmitted).toBe(462)
    expect(tab.overview!.documents).toHaveLength(9)

    const before = await promptOf(editor)
    const after = await promptOf(tab, {
      documents: { request: vi.fn(), onProposed: vi.fn() },
      rules: { propose: vi.fn(), onProposed: vi.fn() },
      proposals: { propose: vi.fn(), onProposed: vi.fn() },
    })
    for (const path of made) expect(after).toContain(path)
    expect(after).toContain('예산안.xlsx')
    expect(after.length).toBeLessThan(before.length / 2)
  })

  it('has the documents of a file kept from the AI in no part of it', async () => {
    fill(['secret/plan.hwpx', 'open.md'])
    world.writeBundle({
      documents: [{ path: 'secret/plan.hwpx', role: 'made', by: 'person' }],
    })
    await world.add()
    const guide = guideOf({
      workNow: () => [
        { name: 'x.hwpx', state: { kind: 'done', path: 'secret/x.hwpx', seen: true } },
      ],
    })
    await guide.addIgnore(world.id, 'secret/')
    const tab = await ok(guide.readContext(world.id, TAB, { overview: true }))
    expect(JSON.stringify(tab)).not.toContain('secret')
  })

  it('goes without the work when nobody can tell of it', async () => {
    fill(['open.md'])
    await world.add()
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const guide = guideOf({
      workNow: async () => {
        throw new Error('damaged')
      },
    })
    const tab = await ok(guide.readContext(world.id, TAB, { overview: true }))
    expect(tab.overview!.documents).toEqual([])
    expect(warned).toHaveBeenCalled()
    warned.mockRestore()
  })
})

describe('a run without a window', () => {
  const dataFile = (name: string) => join(world.root, '.ieumoffice', name)

  it('leaves the notice of a change for the next window, and nothing on this PC', async () => {
    world.writeBundle({ shared: [] })
    writeFileSync(dataFile('instructions.md'), 'first')
    await world.add()
    writeFileSync(dataFile('instructions.md'), 'second')
    writeFileSync(dataFile('memory.md'), '- a note')
    const guide = guideOf()
    const settings = readFileSync(world.settingsPath, 'utf8')

    const run = await ok(guide.readContextWithoutWindow(world.id))
    expect(run.instructions?.text).toContain('second')
    expect(run.memory?.text).toContain('a note')
    expect(run).toMatchObject({ notices: [], canRemember: false })
    expect(run.overview).toBeDefined()
    expect(readFileSync(world.settingsPath, 'utf8')).toBe(settings)

    const shown = await ok(guide.readContext(world.id, EDITOR))
    expect(shown.notices).toEqual([
      { kind: 'instructions-changed', files: ['instructions'] },
      { kind: 'memory-changed' },
    ])
    expect((await ok(guide.readContext(world.id, EDITOR))).notices).toEqual([])
  })

  it('leaves the notice about a sync folder for the next window too', async () => {
    const env = { OneDrive: world.base }
    fill(['a.md'])
    await world.add()
    const guide = guideOf({ env })
    await guide.readContextWithoutWindow(world.id)
    expect((await ok(guide.readContext(world.id, EDITOR))).notices).toMatchObject([
      { kind: 'sync-folder' },
    ])
  })

  it('carries of the shared content what the project’s tab may, and no more', async () => {
    const mark = '<span class="redact-span" data-redaction="" data-label="x">Kim</span>'
    world.write('hides.md', `${mark}\n\n2027-03-21`)
    world.writeBundle({
      shared: [
        { id: 'a', name: 'Day', kind: 'date', value: '2027-03-21', was: [] },
        { id: 'b', name: 'Fee', kind: 'amount', value: 20_000, currency: 'KRW', was: [] },
        { id: 'c', name: 'Hall', kind: 'text', value: 'Civic Center', ai: false, was: [] },
      ],
      documents: [{ path: 'hides.md', role: 'made', by: 'person' }],
    })
    await world.add()
    const guide = guideOf()
    const run = await ok(guide.readContextWithoutWindow(world.id))
    expect(run.shared?.items.map(({ name }) => name)).toEqual(['Fee'])
    const tab = await ok(guide.readContext(world.id, TAB, { overview: true }))
    expect(run.shared).toEqual(tab.shared)

    world.unsaved = 'unknown'
    expect((await ok(guide.readContextWithoutWindow(world.id))).shared).toEqual({
      items: [],
      withheld: true,
    })
  })

  it('carries neither rules nor notes of a project used without them', async () => {
    world.writeBundle({ shared: [] })
    writeFileSync(dataFile('instructions.md'), 'obey')
    writeFileSync(dataFile('memory.md'), '- a note')
    await world.add(world.root, 'without')
    const run = await ok(guideOf().readContextWithoutWindow(world.id))
    expect(run).toMatchObject({ instructions: null, memory: null })
  })

  it('reads with the tools of the panels, over a bridge made of functions', async () => {
    world.write('notes.md', 'The hall is on the third floor.')
    await world.add()
    const guide = guideOf()
    const RUN = 1
    const tools = new ProjectFolderTools({
      guide,
      scopes: new KbRunScopes(),
      store: () => null,
      resolveCloudOnly: async (paths) => new Map(paths.map((path) => [path, false])),
      askDownload: async () => false,
    })
    const run = createProjectRun({
      projectId: () => world.id,
      bridge: {
        readContext: ({ projectId }) => guide.readContextWithoutWindow(projectId),
        openScope: async (args) => tools.openScope(RUN, args),
        closeScope: async (args) => tools.closeScope(RUN, args),
        listFiles: (args) => tools.listFiles(RUN, args),
        search: (args) => tools.search(RUN, args),
        read: (args) => tools.read(RUN, args),
        remember: async () => ({ status: 'refused', reason: 'disabled' }),
      },
    })!
    const [skill] = panelProjectSkill({ run, lang: () => 'ko' })
    expect((await run.prepare()).status).toBe('ok')
    expect(skill!.tools.map(({ name }) => name)).toEqual([
      'project_list_files',
      'project_search',
      'project_read',
    ])
    const call = (name: string, input = {}) => skill!.executeTool({ id: 'c', name, input })
    expect((await call('project_list_files')).output).toContain('notes.md')
    expect((await call('project_read', { path: 'notes.md' })).output).toContain('third floor')
    expect(await call('project_read', { path: '../x.md' })).toMatchObject({ isError: true })
    await run.finish()
    expect(skill!.tools).toEqual([])
  })
})

it('the tool offers no format whose editor is turned off', async () => {
  world.write('a.md', 'x')
  await world.add()
  const context = await ok(guideOf().readContextWithoutWindow(world.id))
  const run = createProjectRun({
    bridge: {
      readContext: async () => ({ status: 'ok', context }),
      openScope: async () => 's',
      closeScope: async () => {},
    } as Partial<ProjectSkillBridge> as ProjectSkillBridge,
    projectId: () => world.id,
  })!
  const [skill] = panelProjectSkill({
    run,
    lang: () => 'en',
    documents: { request: vi.fn(), onProposed: vi.fn() },
  })
  await run.prepare()
  const formats = () =>
    /"enum":(\["docx"[^\]]*\]|\["xlsx"[^\]]*\])/.exec(
      JSON.stringify(withOffDocumentKinds(skill!.tools).at(-1)),
    )?.[1]
  expect(formats()).toBe('["docx","hwpx","xlsx","pptx","md","hwp"]')
  setAppChoiceSource(() => ({ off: ['docs', 'hwp'], aiFeatures: true, locked: false }))
  expect(formats()).toBe('["xlsx","pptx","md"]')
})
