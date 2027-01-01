import { chmod, cp, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import type { RequestedDocument } from '@genoffice/project-store/work-api'
import JSZip from 'jszip'
import { ask, counted, LAST_YEAR, MADE, makeDocuments } from './project-bundle-lib'
import { PF_ROOT, projectTab, removeRun, scratch } from './project-folder-user-lib'
import { call, FakeAi, type Writer } from './project-work-ai'
import {
  finish,
  handOver,
  newProject,
  press,
  row,
  shellPage,
  shotFailure,
  startApp,
  stateOf,
  work,
  type StartOptions,
  type World,
} from './project-work-lib'
import type { LaunchedApp } from './helpers'

/** What the walks through documents that exist and are changed by the AI share */

export const NAME = '봄 워크숍'

/** The number of the line that reads like this, as the model was shown the document */
export type LineOf = (text: string) => number

function linesIn(shown: string): LineOf {
  const lines = shown.split('\n').flatMap((line) => {
    const [, at, text] = /^(\d+)\| (?:r\d+c\d+: |[A-Z]+\d+: )?(.*)$/.exec(line) ?? []
    return at === undefined ? [] : [{ at: Number(at), text: text! }]
  })
  return (text) => {
    const found = lines.find((line) => line.text.includes(text))
    if (!found) throw new Error(`no line reads "${text}" in:\n${shown}`)
    return found.at
  }
}

/** A model that reads the document (and first these files), then makes these changes at once */
export const changing =
  (changes: (at: LineOf) => object[], files: readonly string[] = []): Writer =>
  ({ results }) => {
    const file = files[results.length]
    if (file !== undefined) return call('project_read', { path: file })
    const [shown, said] = results.slice(files.length)
    if (shown === undefined) return call('read_document')
    if (said === undefined) {
      return call('change_document', { changes: changes(linesIn(shown)), done: true })
    }
    return '다 고쳤습니다.'
  }

/** A document of the project that is to be changed */
export const toEdit = (path: string, summary = '점심을 뷔페로 바꿈'): RequestedDocument => ({
  ...{ how: 'edit', path, name: '', format: '', what: '점심을 뷔페로 바꾼다', summary },
})

export const toCopy = (path: string, name: string): RequestedDocument => ({
  ...{ how: 'copy', path, name, format: '', what: '올해 것으로', summary: '올해 내용으로 바꿈' },
})

/** The person asks for changes, sees the plan and starts it */
export async function startChanges(
  world: Pick<World, 'ai' | 'tab'>,
  documents: RequestedDocument[],
): Promise<void> {
  const { tab } = world
  await handOver(world, documents, { said: '점심을 뷔페로 바꿨어. 문서에 반영해 줘.' })
  await expect(tab.locator('.work-planned')).toHaveCount(documents.length)
  await press(tab, '시작')
  await expect(tab.locator('.work-plan')).toHaveCount(0)
}

/** A project with one document of every format, picked as those the person makes */
async function projectOf(
  launched: LaunchedApp,
  ai: FakeAi,
  options: StartOptions,
  source: string,
  more: Record<string, string> = {},
): Promise<World> {
  const world = await newProject(launched, ai, options, NAME, more)
  await cp(source, world.dir, { recursive: true })
  await world.tab.reload()
  await expect
    .poll(async () => (await ask(world.tab, 'pickable', {})).length)
    .toBeGreaterThan(MADE.length)
  const documents = [
    ...MADE.map((path) => ({ path, role: 'made' as const })),
    { path: LAST_YEAR, role: 'reference' as const },
  ]
  expect(await ask(world.tab, 'setRoles', { documents })).toEqual({ status: 'ok' })
  await counted(world.tab)
  return world
}

/**
 * Starts the app again with the same data, and opens the project the way a person does.
 * `isCopyLeft`: it asks about recovery copies first, and the person decides later
 */
async function startAgain(options: StartOptions, isCopyLeft: boolean): Promise<World> {
  const launched = await startApp(options)
  const page = await shellPage(launched.app)
  if (isCopyLeft) await page.locator('.recovery-list-close').click({ timeout: 30_000 })
  await page.locator('.tab-bar .tab-home').click()
  await page.locator('.nav-item', { hasText: '프로젝트' }).first().click()
  await page.locator('.projects-row-main', { hasText: NAME }).first().click()
  const tab = await projectTab(launched.app, NAME)
  const dir = join(PF_ROOT, options.run, options.own, 'docs', NAME)
  return { ...launched, page, tab, dir, ai: options.ai, name: NAME }
}

/** The same app again; the one before has to be gone */
type Again = (isCopyLeft?: boolean) => Promise<World>

/**
 * The walks of one file: each gets an app of its own with the documents of the project, and
 * its windows are pictured when it fails. `more` are
 * further files of the project, `workDir` is a folder for what a walk makes on its way
 */
export function editWalks(name: string, more: Record<string, string> = {}) {
  const run = `${name}-${process.pid}-${Date.now()}`
  const source = join(PF_ROOT, run, 'source')
  const workDir = join(PF_ROOT, run, 'work')
  const ai = new FakeAi()
  let baseUrl = ''
  test.beforeAll(async () => {
    test.setTimeout(180_000)
    await makeDocuments(source, workDir)
    baseUrl = await ai.listen()
  })
  test.afterAll(async () => {
    await ai.close()
    await removeRun(run)
  })
  const inProject = async (
    own: string,
    walk: (world: World, again: Again) => Promise<void>,
  ): Promise<void> => {
    test.setTimeout(240_000)
    await scratch(run, own)
    ai.reset()
    const options = { run, own, ai, baseUrl }
    let launched = await startApp(options)
    try {
      await walk(
        await projectOf(launched, ai, options, source, more),
        async (isCopyLeft = false) => {
          const world = await startAgain(options, isCopyLeft)
          launched = world
          return world
        },
      )
    } catch (error) {
      await shotFailure(launched, `${name}-${own}`)
      throw error
    } finally {
      await finish(launched)
    }
  }
  return { ai, workDir, inProject }
}

/** The document of the work gets into this state */
export async function untilState(tab: Page, name: string, state: object): Promise<void> {
  await expect
    .poll(() => stateOf(tab, name), { message: name, timeout: 60_000 })
    .toMatchObject(state)
}

/** Opens the changed places of a document from its line */
export async function lookAt(tab: Page, name: string): Promise<void> {
  await row(tab, name)
    .getByRole('button', { name: `확인: ${name}` })
    .click()
  await expect(tab.getByRole('heading', { name: new RegExp(`^${name}`) })).toBeVisible()
}

/**
 * The newest work on the document made this many changes and left this many places. A document
 * that is open counts as seen, so its line in the work is gone at once: this is what stays
 */
export async function untilChanged(tab: Page, path: string, made: number, left = 0): Promise<void> {
  const counts = async () => {
    const [run] = (await ask(tab, 'changes', { path }))?.runs ?? []
    return run && [run.places.length, run.byAi?.left.length]
  }
  await expect.poll(counts, { message: path, timeout: 60_000 }).toEqual([made, left])
}

/** The first bytes of documents that work kept beside its record, over all projects */
export async function keptBases(userDataDir: string): Promise<string[]> {
  const names = await readdir(join(userDataDir, 'project-work'), { recursive: true }).catch(
    () => [],
  )
  return names.filter((name) => name.includes('.base'))
}

interface KeptWork {
  orders: { jobs: { name: string; state: { kind: string } }[] }[]
}

/** The document stands like this in the record of the work on disk: what the next start finds */
export async function untilKept(userDataDir: string, name: string, kind: string): Promise<void> {
  const dir = join(userDataDir, 'project-work')
  const kinds = async () => {
    const files = (await readdir(dir)).filter((file) => file.endsWith('.json'))
    // one that is written just now is read again
    const texts = await Promise.all(files.map((file) => readFile(join(dir, file), 'utf8'))).catch(
      () => [],
    )
    return texts
      .flatMap((text) => (JSON.parse(text) as KeptWork).orders)
      .flatMap(({ jobs }) => jobs.filter((job) => job.name === name))
      .map(({ state }) => state.kind)
  }
  await expect.poll(kinds, { message: name, timeout: 60_000 }).toEqual([kind])
}

export const idOf = (tab: Page): Promise<string> =>
  tab.evaluate(() => new URLSearchParams(location.search).get('project') ?? '')

export const stale = async (tab: Page) => (await work(tab, 'open', {}))?.stale ?? []

export const times = (text: string, part: string): number => text.split(part).length - 1

/** Writes the document anew with one part of it changed */
export async function rewritePart(
  path: string,
  part: string,
  change: (xml: string) => string,
): Promise<void> {
  const zip = await JSZip.loadAsync(await readFile(path))
  const before = await zip.file(part)!.async('string')
  const after = change(before)
  if (after === before) throw new Error(`${part} reads as before`)
  zip.file(part, after)
  await writeFile(path, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
}

export const setReadOnly = (path: string, isOn: boolean): Promise<void> =>
  chmod(path, isOn ? 0o444 : 0o666)
