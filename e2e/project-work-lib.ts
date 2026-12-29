import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, type ElectronApplication, type Page } from '@playwright/test'
import type {
  ProjectWorkApi,
  RequestedDocument,
  WorkDocument,
  WorkSnapshot,
} from '@genoffice/project-store/work-api'
import { AI_SETTINGS_NOTICE_SEEN, launchShell, type LaunchedApp } from './helpers'
import { call, FakeAi, MODEL } from './project-work-ai'
import { PF_ROOT, projectTab, scratch, shotPath } from './project-folder-user-lib'

/** What the walks through documents handed to the AI share: the app beside its fake AI, and a hand on the project's tab */

export interface World extends LaunchedApp {
  ai: FakeAi
  /** The project's own tab */
  tab: Page
  /** The folder of the project */
  dir: string
  name: string
}

const PROGRAMS = ['claude-code', 'codex', 'antigravity', 'copilot'] as const

/** The only AI of this app is the fake one: no program of a subscription is looked for or started */
const aiSettings = (baseUrl: string) => ({
  ...AI_SETTINGS_NOTICE_SEEN,
  provider: 'custom',
  providers: { custom: { apiKey: 'e2e', model: MODEL, baseUrl } },
  customEndpoints: [
    { id: 'fake', name: 'Fake', baseUrl, apiKey: 'e2e', model: MODEL, models: [MODEL] },
  ],
  customEndpoint: 'fake',
  subscriptionOff: Object.fromEntries(PROGRAMS.map((id) => [id, true])),
})

/** The only AI is the script of project-work-program.ts */
const programSettings = () => ({
  ...AI_SETTINGS_NOTICE_SEEN,
  provider: 'copilot',
  subscriptionOff: Object.fromEntries(
    PROGRAMS.filter((id) => id !== 'copilot').map((id) => [id, true]),
  ),
})

/** Memory enough to write side by side, whatever else this computer does */
async function giveMemory(app: ElectronApplication): Promise<void> {
  await app.evaluate(() => {
    const os = process.getBuiltinModule('os')
    const { total } = process.getSystemMemoryInfo()
    os.freemem = () => total * 1024
    process.getSystemMemoryInfo = () =>
      ({ ...{ total, free: total }, fileBacked: 0, purgeable: 0 }) as never
    process.getBuiltinModule('module').syncBuiltinESMExports()
  })
}

export interface BoxAnswer {
  message: string
  buttons: string[]
}

/** Message boxes are answered from here and never shown; the system's notifications are kept away too */
async function quietBoxes(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ dialog }) => {
    const g = globalThis as { e2eBoxes?: object[]; e2eAnswers?: number[] }
    g.e2eBoxes = []
    g.e2eAnswers = []
    dialog.showMessageBox = (async (...args: unknown[]) => {
      const options = args.at(-1) as { message: string; buttons?: string[]; cancelId?: number }
      g.e2eBoxes!.push({ message: options.message, buttons: options.buttons ?? [] })
      return { response: g.e2eAnswers!.shift() ?? options.cancelId ?? 0, checkboxChecked: false }
    }) as typeof dialog.showMessageBox
  })
}

export const boxesOf = (app: ElectronApplication): Promise<BoxAnswer[]> =>
  app.evaluate(() => (globalThis as { e2eBoxes?: BoxAnswer[] }).e2eBoxes ?? [])

export const answerNextBox = (app: ElectronApplication, button: number): Promise<void> =>
  app.evaluate((_electron, index) => {
    ;(globalThis as { e2eAnswers?: number[] }).e2eAnswers!.push(index)
  }, button)

export interface StartOptions {
  run: string
  /** Its folder within the run; the same one again starts the app a second time */
  own: string
  ai: FakeAi
  baseUrl: string
  lang?: string
  settings?: Record<string, unknown>
  /** An agent program in the place of the server; it lies in this folder */
  programDir?: string
}

export async function startApp(options: StartOptions): Promise<LaunchedApp> {
  const { run, own, baseUrl, programDir, settings, lang = 'ko' } = options
  const userDataDir = await scratch(run, own, 'userdata')
  const home = await scratch(run, own, 'home')
  const aiPath = join(userDataDir, 'ai-settings.json')
  if (!existsSync(aiPath)) {
    const stored = programDir ? programSettings() : aiSettings(baseUrl)
    await writeFile(aiPath, JSON.stringify(stored))
  }
  const isAgain = existsSync(join(userDataDir, 'app-settings.json'))
  const launched = await launchShell({
    userDataDir,
    lang,
    ...(!isAgain && {
      onboardingSeen: true,
      settings: { defaultSaveDir: await scratch(run, own, 'docs'), ...settings },
    }),
    videoDir: 'project-work',
    recordVideo: false,
    env: {
      HOME: home,
      USERPROFILE: home,
      CODEX_HOME: join(home, 'codex'),
      ...(programDir && { PATH: programDir + delimiter + process.env.PATH }),
    },
  })
  await giveMemory(launched.app)
  await quietBoxes(launched.app)
  return launched
}

/** The page with the tabs and home: a tab that comes back after a crash may be there before it */
export async function shellPage(app: ElectronApplication): Promise<Page> {
  let shell: Page | undefined
  await expect
    .poll(async () => {
      for (const page of app.windows()) {
        if (
          (await page
            .locator('.tab-bar')
            .count()
            .catch(() => 0)) > 0
        )
          shell = page
      }
      return !!shell
    })
    .toBe(true)
  return shell!
}

/** Makes the project the way a person does, with these files in its folder */
export async function newProject(
  launched: LaunchedApp,
  ai: FakeAi,
  { run, own }: StartOptions,
  name: string,
  files: Record<string, string>,
): Promise<World> {
  const { app, page } = launched
  await page.locator('.nav-item', { hasText: '프로젝트' }).first().click()
  await page.getByRole('button', { name: '새 프로젝트' }).click()
  await page.locator('.projects-create input').fill(name)
  await page.getByRole('button', { name: '만들기', exact: true }).click()
  const tab = await projectTab(app, name)
  const dir = join(PF_ROOT, run, own, 'docs', name)
  for (const [path, text] of Object.entries(files)) {
    await mkdir(join(dir, path, '..'), { recursive: true })
    await writeFile(join(dir, path), text)
  }
  await tab.reload()
  return { ...launched, ai, tab, dir, name }
}

export const copyInto = (from: string, dir: string) => cp(from, dir, { recursive: true })

/** Ends the app however far it is, and lets it stop what it writes */
export async function finish({ app }: Pick<LaunchedApp, 'app'>): Promise<void> {
  const child = app.process()
  if (child.exitCode !== null || child.signalCode !== null) return
  await app
    .evaluate(({ dialog }) => {
      dialog.showMessageBox = (async () => ({
        response: 0,
        checkboxChecked: false,
      })) as typeof dialog.showMessageBox
    })
    .catch(() => undefined)
  const timer = setTimeout(() => child.kill('SIGKILL'), 20_000)
  try {
    await app.close()
  } finally {
    clearTimeout(timer)
  }
}

// ────────────────────────── the project's tab ──────────────────────────

type Api = Omit<ProjectWorkApi, 'onChanged' | 'onShowWork' | 'request' | 'proposeRule' | 'counts'>

/** One request of the project's own tab, as its screen makes it */
export async function work<K extends keyof Api>(
  tab: Page,
  method: K,
  args: Omit<Parameters<Api[K]>[0], 'projectId'>,
): Promise<Awaited<ReturnType<Api[K]>>> {
  return tab.evaluate(
    ([name, own]) => {
      const api = (window as unknown as { projectWorkApi: Record<string, unknown> }).projectWorkApi
      const projectId = new URLSearchParams(location.search).get('project')
      return (api[name] as (args: object) => Promise<never>)({ projectId, ...(own as object) })
    },
    [method, args] as const,
  )
}

export async function snapshot(tab: Page): Promise<WorkSnapshot> {
  const now = await work(tab, 'open', {})
  if (!now) throw new Error('the project is gone')
  return now
}

export async function stateOf(tab: Page, name: string): Promise<WorkDocument['state'] | null> {
  const { documents } = await snapshot(tab)
  return documents.find((each) => each.name === name)?.state ?? null
}

/** The document gets into this state */
export async function until(
  tab: Page,
  name: string,
  kind: WorkDocument['state']['kind'],
): Promise<void> {
  await expect
    .poll(async () => (await stateOf(tab, name))?.kind, { message: name, timeout: 60_000 })
    .toBe(kind)
}

export async function say(tab: Page, text: string): Promise<void> {
  await tab.locator('.kb-ask .ai-input-box textarea').fill(text)
  await tab.locator('.kb-ask .ai-input-box .ai-send-btn').click()
}

/** The person asks, and the model hands these documents to the app */
export async function handOver(
  { ai, tab }: Pick<World, 'ai' | 'tab'>,
  documents: RequestedDocument[],
  more: { said?: string; values?: object[]; answer?: string } = {},
): Promise<void> {
  const { said = '문서를 만들어 줘', ...rest } = more
  ai.talk.push(call('project_make_documents', { documents, ...rest }), '맡겼습니다.')
  await say(tab, said)
}

/** The line of a document in the first list */
export const row = (tab: Page, name: string) =>
  tab.locator('.project-row', { hasText: name }).first()

export const press = (tab: Page, name: string | RegExp) =>
  tab
    .locator('.project-main')
    .getByRole('button', { name, ...(typeof name === 'string' && { exact: true }) })
    .first()
    .click()

/** What a screen reader calls the thing that has the keyboard */
export const focused = (tab: Page): Promise<string> =>
  tab.evaluate(() => {
    const now = document.activeElement
    const by = document.getElementById(now?.getAttribute('aria-labelledby')?.split(' ')[0] ?? '')
    const label = by ?? (now as HTMLInputElement | null)?.labels?.[0] ?? now
    return (now?.getAttribute('aria-label') ?? label?.textContent ?? '').trim()
  })

/** Presses Tab until the thing with this name has the keyboard */
export async function tabTo(tab: Page, name: RegExp): Promise<void> {
  const passed: string[] = []
  for (let presses = 0; presses < 80; presses++) {
    await tab.keyboard.press('Tab')
    const now = await focused(tab)
    if (name.test(now)) return
    passed.push(now)
  }
  throw new Error(`Tab does not reach ${name}: ${passed.join(' | ')}`)
}

export const chatLine = (tab: Page, text: string) => tab.locator('.work-line', { hasText: text })

export const notice = (tab: Page) => tab.locator('.work-notices')

export const instructionsIn = (dir: string): Promise<string> =>
  readFile(join(dir, '.ieumoffice', 'instructions.md'), 'utf8').catch(() => '')

/** The switch for all AI features, as the settings press it */
export const turnAi = (shell: Page, aiFeatures: boolean): Promise<unknown> =>
  shell.evaluate(
    (on) =>
      (
        window as unknown as {
          aiOfficeEditorChoice: { set(patch: { aiFeatures: boolean }): Promise<unknown> }
        }
      ).aiOfficeEditorChoice.set({ aiFeatures: on }),
    aiFeatures,
  )

/** The switch of one program in the settings (decision 0114) */
export const turnProgram = (shell: Page, isOff: boolean): Promise<unknown> =>
  shell.evaluate(
    (off) =>
      (
        window as unknown as {
          aiOfficeSubscription: {
            setSubscriptionOff(provider: string, off: boolean): Promise<unknown>
          }
        }
      ).aiOfficeSubscription.setSubscriptionOff('copilot', off),
    isOff,
  )

/** What was on screen when a test failed: one picture for each page of the app */
export async function shotFailure({ app }: Pick<LaunchedApp, 'app'>, test: string): Promise<void> {
  for (const [n, page] of app.windows().entries()) {
    await page
      .screenshot({ path: shotPath(`failed-${test}-${n}`), timeout: 5_000 })
      .catch(() => undefined)
  }
}
