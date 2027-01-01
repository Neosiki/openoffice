import { cp, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { closeAndSaveVideo, hardKill, launchShell, type LaunchedApp } from './helpers'
import {
  alignAll,
  ask,
  BUDGET,
  counted,
  DECK,
  edit,
  EDITED,
  isFile,
  isReady,
  LAST_YEAR,
  MADE,
  makeDocuments,
  MAP,
  markedPixels,
  newPage,
  NOTICE,
  openDocument,
  PAGE,
  pagesOf,
  PLAN,
  POST,
  REPORT,
  save,
  share,
  slidesIn,
  splitWith,
  tabsOf,
  textOf,
  viewsOf,
  windowPicture,
  type Made,
} from './project-bundle-lib'
import {
  PF_ROOT,
  projectTab,
  queueTurns,
  recorded,
  removeRun,
  scratch,
  shot,
  shotPath,
  stubEverything,
} from './project-folder-user-lib'

/**
 * The linked documents of a project (decision 0287) in the built app: a value that several
 * documents share changes once, and every document follows in its own format, open or not.
 * The AI is a stub and the documents are made by the test.
 */

const NAME = '봄 워크숍'
const RUN = `bundle-${process.pid}-${Date.now()}`
const SOURCE = join(PF_ROOT, RUN, 'source')
const WORK = join(PF_ROOT, RUN, 'work')

test.beforeAll(async () => {
  test.setTimeout(180_000)
  await makeDocuments(SOURCE, WORK)
})
test.afterAll(() => removeRun(RUN))

interface World extends LaunchedApp {
  tab: Page
  /** The folder of the project */
  dir: string
}

const launch = async (own: string, settings: object = {}): Promise<LaunchedApp> =>
  launchShell({
    userDataDir: await scratch(RUN, own, 'userdata'),
    lang: 'ko',
    onboardingSeen: true,
    settings: { defaultSaveDir: await scratch(RUN, own, 'docs'), ...settings },
    videoDir: 'project-bundle',
    recordVideo: false,
  })

/** Makes the project the way a person does, and lets the documents come into its folder */
async function newProject(launched: LaunchedApp, own: string): Promise<World> {
  const { app, page } = launched
  await stubEverything(app)
  await page.reload()
  await page.locator('.nav-item', { hasText: '프로젝트' }).first().click()
  await page.getByRole('button', { name: '새 프로젝트' }).click()
  await page.locator('.projects-create input').fill(NAME)
  await page.getByRole('button', { name: '만들기', exact: true }).click()
  const tab = await projectTab(app, NAME)
  const dir = join(PF_ROOT, RUN, own, 'docs', NAME)
  await cp(SOURCE, dir, { recursive: true })
  await tab.reload()
  return { ...launched, tab, dir }
}

/** A project whose documents are picked and share the date */
async function linkedProject(own: string, settings: object = {}): Promise<World & { day: string }> {
  const launched = await launch(own, settings)
  try {
    const world = await newProject(launched, own)
    return { ...world, day: await link(world.tab) }
  } catch (error) {
    await finish(launched)
    throw error
  }
}

async function link(tab: Page): Promise<string> {
  await expect
    .poll(async () => (await ask(tab, 'pickable', {})).length)
    .toBeGreaterThan(MADE.length)
  const documents = [
    ...MADE.map((path) => ({ path, role: 'made' as const })),
    { path: LAST_YEAR, role: 'reference' as const },
  ]
  expect(await ask(tab, 'setRoles', { documents })).toEqual({ status: 'ok' })
  const day = await share(tab, { kind: 'date', name: '날짜', raw: '2027-03-13' })
  await counted(tab)
  return day
}

const moveDay = (tab: Page, id: string, raw: string) =>
  share(tab, { id, kind: 'date', name: '날짜', raw })

async function finish(launched: LaunchedApp): Promise<void> {
  // a test that ends its app itself, and fails before the next one, has none to close
  if (launched.page.isClosed() && launched.app.windows().length === 0) return
  await closeAndSaveVideo(launched, 'project-bundle')
}

/** The date in each document as it reads after the alignment to 21 March, a Sunday */
const ALIGNED: Record<Made, string> = {
  [PLAN]: '2027. 3. 21.(일)',
  [REPORT]: '3월 21일(일)',
  [NOTICE]: '2027년 3월 21일(일)',
  [BUDGET]: '3월 21일',
  [DECK]: '3. 21.(일)',
  [POST]: '3월 21일 일요일',
  [PAGE]: '2027년 3월 21일(일)',
  [MAP]: '3월 21일(일)',
}

/** Writes the line of the notice that has the date anew, by hand */
async function retype(word: Page, text: string): Promise<void> {
  const line = word.getByText(/^일시: 2027년 3월/).last()
  await expect(async () => {
    await line.click({ clickCount: 3 })
    const picked = await word.evaluate(() => getSelection()?.toString() ?? '')
    expect(picked.trim()).toMatch(/^일시: .*오후 2시$/)
  }).toPass()
  await word.keyboard.type(text)
}

const row = (tab: Page, name: string) => tab.locator('.project-row', { hasText: name })

test('one value changes in every document, without an AI', async () => {
  test.setTimeout(300_000)
  const own = 'walk'
  const launched = await launch(own, { aiFeatures: false })
  try {
    const { app, page, tab, dir } = await newProject(launched, own)
    const before = await readFile(join(dir, POST))

    await test.step('1. the documents to keep in line are picked', async () => {
      await expect(tab.locator('.project-ai')).toHaveCount(0)
      await expect(tab.getByRole('heading', { name: '함께 맞출 문서를 골라 주세요' })).toBeVisible()
      const all = tab.locator('.project-pick')
      await expect(all).toHaveCount(MADE.length + 1)
      for (const name of MADE) await all.filter({ hasText: name }).locator('input').check()
      await tab.getByRole('button', { name: `문서 ${MADE.length}개 고르기` }).click()
      await expect(row(tab, PLAN)).toBeVisible()
      await counted(tab)
    })

    await test.step('2. the values they repeat are offered and taken', async () => {
      await tab.getByRole('button', { name: '보기', exact: true }).click()
      const names = tab.getByRole('textbox')
      await expect(names.first()).toHaveValue('일시')
      const given = await names.evaluateAll((all) =>
        all.map((each) => (each as HTMLInputElement).value),
      )
      // the date and the time stand behind the same word: only one of them has it as its name
      expect(given.filter((name) => name === '일시')).toHaveLength(1)
      const ticks = tab.locator('.project-column input[type=checkbox]')
      await ticks.first().check()
      await tab.getByRole('button', { name: '1개 넣기' }).click()
      await expect(tab.getByText('2027년 3월 13일(토)').first()).toBeVisible()
    })

    await test.step('3. the date moves, one place stays', async () => {
      await tab
        .getByRole('button', { name: /^고치기/ })
        .first()
        .click()
      await tab.locator('input[type=date]').fill('2027-03-21')
      await tab.getByRole('button', { name: '바꾸기', exact: true }).click()
      const apply = tab.getByRole('button', { name: /^\d+곳 맞추기$/ })
      await expect(apply).toBeVisible()
      const budget = tab.getByRole('region', { name: BUDGET })
      await budget.getByRole('checkbox').first().uncheck()
      await apply.click()
      await expect(tab.getByRole('heading', { name: `맞춤 ${MADE.length - 1}` })).toBeVisible({
        timeout: 30_000,
      })
      for (const name of MADE) {
        const text = await textOf(join(dir, name), WORK)
        if (name === BUDGET) expect(text).toContain('3월 13일 시민회관')
        else expect(text, name).toContain(ALIGNED[name])
      }
      expect(await textOf(join(dir, PLAN), WORK)).toContain('2026년 3월 13일')
      expect(await readFile(join(dir, LAST_YEAR))).toEqual(await readFile(join(SOURCE, LAST_YEAR)))
    })

    await test.step('4. one document is looked at, another taken back', async () => {
      await tab.getByRole('button', { name: '문서 목록으로' }).first().click()
      await row(tab, POST).getByRole('button', { name: /^확인/ }).click()
      await expect(tab.locator('ins', { hasText: '3월 21일 일요일' })).toBeVisible()
      await tab.getByRole('button', { name: '되돌리기', exact: true }).click()
      await expect(tab.getByText('고치기 전으로 되돌렸습니다.')).toBeVisible()
      expect(await readFile(join(dir, POST))).toEqual(before)
    })

    await test.step('5. a hand-made change is noticed above the document', async () => {
      const file = join(dir, NOTICE)
      const word = await openDocument(app, page, dir, NOTICE)
      await expect(word.locator('.ai-changed').first()).toBeVisible()
      await retype(word, '일시: 2027년 3월 28일(일) 오후 2시')
      await save(app, word, NOTICE)
      await expect.poll(() => textOf(file, WORK)).toContain('3월 28일(일)')
      const line = page.locator('.save-notice-line')
      await expect(line).toContainText('일시', { timeout: 20_000 })
      await expect(line).toContainText('2027년 3월 28일')
      await line.getByRole('button', { name: '맞출 곳 보기' }).click()
      await expect(tab.getByRole('button', { name: /^\d+곳 맞추기$/ })).toBeVisible()
    })
    expect((await recorded(app)).streams).toHaveLength(0)
  } catch (error) {
    await shotOfAll(launched.app)
    throw error
  } finally {
    await finish(launched)
  }
})

/** Aligns a document that is open; answers with the page that shows it now */
async function alignOpen({ app, tab, dir }: World, name: Made): Promise<Page> {
  const before = new Set(await pagesOf(app, name))
  const result = await alignAll(tab, { path: name })
  expect(result.get(name)).toMatchObject({ changed: 1 })
  expect(result.get(name)).not.toHaveProperty('refused')
  expect(result.get(name)).not.toHaveProperty('reopen')
  expect(await textOf(join(dir, name), WORK), name).toContain(ALIGNED[name])
  return newPage(app, name, before)
}

for (const name of MADE) {
  test(`${name}: open while it is aligned, it shows the new text and saves it on`, async () => {
    test.setTimeout(180_000)
    const world = await linkedProject(`open-${MADE.indexOf(name)}`)
    const { app, page, tab, dir, day } = world
    const file = join(dir, name)
    try {
      await openDocument(app, page, dir, name)
      await moveDay(tab, day, '2027-03-21')
      const editor = await alignOpen(world, name)
      await expect.poll(() => markedPixels(editor), { timeout: 30_000 }).toBeGreaterThan(100)
      const aligned = await readFile(file)
      await shot(editor, `aligned-${MADE.indexOf(name)}`)
      // the marks are no change of the document
      const isDirty = await page.evaluate(() => document.title)
      expect(isDirty).not.toContain('*')

      await edit(editor, name)
      await save(app, editor, name)
      await expect
        .poll(async () => (await readFile(file)).equals(aligned), { timeout: 30_000 })
        .toBe(false)
      const text = await textOf(file, WORK)
      expect(text).toContain(ALIGNED[name])
      if (name !== DECK) expect(text).toContain(EDITED)
      expect(text).not.toMatch(/ai-changed|ffc107/i)
      expect(await ask(tab, 'changes', { path: name })).toMatchObject({
        runs: [{ places: [{}] }],
      })
    } catch (error) {
      await shotOfAll(app)
      throw error
    } finally {
      await finish(world)
    }
  })
}

const openAgain = (page: Page, projectId: string) =>
  page.evaluate(
    (id) =>
      (
        window as unknown as {
          projectBundleApi: { openWorkspace(args: { projectId: string }): Promise<unknown> }
        }
      ).projectBundleApi.openWorkspace({ projectId: id }),
    projectId,
  )

const idOf = (tab: Page) =>
  tab.evaluate(() => new URLSearchParams(location.search).get('project') ?? '')

const closeTab = (page: Page, id: string) =>
  page.evaluate(
    (own) =>
      (
        window as unknown as { aiOfficeTabs: { close(id: string): Promise<void> } }
      ).aiOfficeTabs.close(own),
    id,
  )

// these are two copies side by side, but Word, Hangul and Markdown have two views in one editor
for (const name of [BUDGET, DECK, PAGE, MAP, NOTICE, PLAN, POST] as const) {
  test(`${name}: both panes follow, and a save of one of them keeps it`, async () => {
    test.setTimeout(180_000)
    const world = await linkedProject(`panes-${MADE.indexOf(name)}`)
    const { app, page, dir, day } = world
    try {
      await moveDay(world.tab, day, '2027-03-21')
      const project = await idOf(world.tab)
      // two tabs of one document need it to be the only one
      for (const { id, filePath } of await tabsOf(page)) {
        if (id !== 'home' && !filePath) await closeTab(page, id)
      }
      await openDocument(app, page, dir, name)
      const [own] = (await tabsOf(page)).filter((each) => isFile(each, name))
      await splitWith(app, page, own!.id)
      const count = name === NOTICE || name === PLAN || name === POST ? 1 : 2
      await expect.poll(async () => (await pagesOf(app, name)).length).toBe(count)
      const before = new Set(await pagesOf(app, name))

      await openAgain(page, project)
      world.tab = await projectTab(app, NAME)
      const result = await alignAll(world.tab, { path: name })
      expect(result.get(name)).toMatchObject({ changed: 1 })
      // the project took the place of one pane: its document comes back there
      for (const item of await page.locator('.tab-item', { hasText: name }).all()) {
        await item.click()
      }
      await expect.poll(async () => (await pagesOf(app, name)).length).toBe(count)
      const panes = await pagesOf(app, name)
      for (const pane of panes) {
        expect(before.has(pane)).toBe(false)
        await isReady(pane, name)
        await expect.poll(() => markedPixels(pane), { timeout: 30_000 }).toBeGreaterThan(100)
      }
      expect((await tabsOf(page)).filter((each) => isFile(each, name))).toHaveLength(count)
      await shot(page, `panes-${MADE.indexOf(name)}`)

      const file = join(dir, name)
      const aligned = await readFile(file)
      await edit(panes[0]!, name)
      await save(app, panes[0]!, name)
      await expect
        .poll(async () => (await readFile(file)).equals(aligned), { timeout: 30_000 })
        .toBe(false)
      expect(await textOf(file, WORK)).toContain(ALIGNED[name])
    } catch (error) {
      await shotOfAll(app)
      throw error
    } finally {
      await finish(world)
    }
  })
}

/** Presses Tab until the thing with this name has the keyboard */
async function tabTo(tab: Page, name: RegExp): Promise<void> {
  const nameNow = () =>
    tab.evaluate(() => {
      const now = document.activeElement
      const label = now?.closest('label')?.textContent ?? ''
      return now?.getAttribute('aria-label') || now?.textContent || label
    })
  const passed: string[] = []
  for (let presses = 0; presses < 80; presses++) {
    await tab.keyboard.press('Tab')
    const now = await nameNow()
    if (name.test(now)) return
    passed.push(now)
  }
  throw new Error(`Tab does not reach ${name}: ${passed.join(' | ')}`)
}

test('the keyboard alone goes all the way', async () => {
  test.setTimeout(180_000)
  const own = 'keys'
  const launched = await launch(own, { aiFeatures: false })
  try {
    const { tab, dir } = await newProject(launched, own)
    const { keyboard } = tab
    await expect(tab.locator('.project-pick')).toHaveCount(MADE.length + 1)
    await tab.locator('body').focus()
    // one stop for the whole list, and the arrows within it
    await tabTo(tab, /\.(hwpx?|docx|xlsx|pptx|md|html|xmind)/)
    for (let n = 0; n <= MADE.length; n++) {
      if (!(await tab.locator('.project-pick input:focus').isChecked()))
        await keyboard.press('Space')
      await keyboard.press('ArrowDown')
    }
    await tabTo(tab, /^문서 \d+개 고르기$/)
    await keyboard.press('Enter')
    await expect(row(tab, PLAN)).toBeVisible()
    await counted(tab)

    await expect(tab.getByRole('button', { name: '보기', exact: true })).toBeVisible()
    await tabTo(tab, /^보기$/)
    await keyboard.press('Enter')
    await tabTo(tab, /일시 넣기/)
    await keyboard.press('Space')
    await tabTo(tab, /^1개 넣기$/)
    await keyboard.press('Enter')
    // it is left once the value is saved; the value itself can also be read before that
    await expect(tab.getByRole('button', { name: '1개 넣기' })).toHaveCount(0)
    await expect(tab.getByText('2027년 3월 13일(토)').first()).toBeVisible()

    await tabTo(tab, /^고치기/)
    await keyboard.press('Enter')
    await expect(tab.locator('input[type=date]')).toBeFocused()
    await tab.locator('input[type=date]').fill('2027-03-21')
    await keyboard.press('Enter')
    const apply = tab.getByRole('button', { name: /^\d+곳 맞추기$/ })
    await expect(apply).toBeVisible()
    await tabTo(tab, /^\d+곳 맞추기$/)
    await keyboard.press('Enter')
    await expect(tab.locator('#align-result')).toBeVisible({ timeout: 30_000 })
    expect(await textOf(join(dir, NOTICE), WORK)).toContain(ALIGNED[NOTICE])

    await keyboard.press('Escape')
    await expect(row(tab, PLAN)).toBeVisible()
    await tabTo(tab, /^확인: /)
    await keyboard.press('Enter')
    await tabTo(tab, /^되돌리기$/)
    await keyboard.press('Enter')
    await expect(tab.getByText('고치기 전으로 되돌렸습니다.')).toBeVisible()
    const back = await Promise.all(MADE.map((name) => same(dir, name)))
    expect(back.filter(Boolean)).toHaveLength(1)

    // the space bar looks into a document and closes that again
    await keyboard.press('Escape')
    await tab.locator('.project-row').first().focus()
    await keyboard.press('Space')
    await expect(tab.locator('.ql-overlay')).toBeVisible()
    await keyboard.press('Space')
    await expect(tab.locator('.ql-overlay')).toHaveCount(0)
    await expect(tab.locator('.project-row').first()).toBeFocused()
  } catch (error) {
    await shotOfAll(launched.app)
    throw error
  } finally {
    await finish(launched)
  }
})

test('unsaved words are never written over, and a saved document follows', async () => {
  test.setTimeout(180_000)
  const world = await linkedProject('unsaved')
  const { app, page, tab, dir, day } = world
  try {
    const editor = await openDocument(app, page, dir, POST)
    await edit(editor, POST)
    await moveDay(tab, day, '2027-03-21')
    const result = await alignAll(tab)
    expect(result.get(POST)).toMatchObject({ changed: 0, refused: 'unsaved' })
    expect(result.get(PLAN)).toMatchObject({ changed: 1 })
    expect(await readFile(join(dir, POST))).toEqual(await readFile(join(SOURCE, POST)))
    await expect(editor.locator('.doc-editor')).toContainText(EDITED)
    await openAgain(page, await idOf(tab))
    await expect(row(tab, POST)).toContainText('저장하지 않은 변경이 있습니다')

    await page.locator('.tab-item', { hasText: POST }).click()
    await save(app, editor, POST)
    await expect.poll(() => textOf(join(dir, POST), WORK)).toContain(EDITED)
    expect((await alignAll(tab, { path: POST })).get(POST)).toMatchObject({ changed: 1 })
    const text = await textOf(join(dir, POST), WORK)
    expect(text).toContain(EDITED)
    expect(text).toContain(ALIGNED[POST])
  } catch (error) {
    await shotOfAll(app)
    throw error
  } finally {
    await finish(world)
  }
})

/** The page with the tab strip: after a crash the tabs come back, and one may be the first page */
async function homeOf(app: ElectronApplication): Promise<Page> {
  const isHome = (page: Page) =>
    page.url().includes('shell/out/renderer') && !page.url().includes('mode=')
  await expect.poll(() => app.windows().some(isHome)).toBe(true)
  return app.windows().find(isHome)!
}

/** The same person starts the app again: nothing is written to its settings before */
async function startAgain(
  own: string,
  project: string,
): Promise<{ launched: LaunchedApp; tab: Page }> {
  const launched = await launchShell({
    userDataDir: join(PF_ROOT, RUN, own, 'userdata'),
    lang: 'ko',
    videoDir: 'project-bundle',
    recordVideo: false,
  })
  const { app } = launched
  try {
    const page = await homeOf(app)
    await stubEverything(app)
    await page.reload()
    await openAgain(page, project)
    return { launched: { ...launched, page }, tab: await projectTab(app, NAME) }
  } catch (error) {
    await shotOfAll(app)
    await finish(launched)
    throw error
  }
}

const same = async (dir: string, name: Made) =>
  (await readFile(join(dir, name))).equals(await readFile(join(SOURCE, name)))

test('an alignment is taken back to the byte after the app was started again', async () => {
  test.setTimeout(240_000)
  const own = 'restart'
  const world = await linkedProject(own)
  let launched: LaunchedApp = world
  try {
    await moveDay(world.tab, world.day, '2027-03-21')
    await alignAll(world.tab)
    const aligned = await readFile(join(world.dir, PLAN))
    const project = await idOf(world.tab)
    await finish(launched)

    const again = await startAgain(own, project)
    launched = again.launched
    const { tab } = again
    expect(await counted(tab)).toMatchObject({ made: MADE.map(() => ({ changed: 1 })) })
    for (const path of MADE) {
      expect(await same(world.dir, path), path).toBe(false)
      expect(await ask(tab, 'revert', { path, force: false }), path).toEqual({ status: 'ok' })
      expect(await same(world.dir, path), path).toBe(true)
    }
    expect(await ask(tab, 'undoRevert', { path: PLAN, force: false })).toEqual({ status: 'ok' })
    expect(await readFile(join(world.dir, PLAN))).toEqual(aligned)
  } finally {
    await finish(launched)
  }
})

/**
 * Ends the app, as a power cut would, right before or after the nth document is put in place:
 * its record is written by then, and is not marked as done yet.
 */
const endAt = (app: ElectronApplication, count: number, when: 'before' | 'after') =>
  app.evaluate(
    (_electron, [dir, nth, moment]) => {
      const files = process.getBuiltinModule('node:fs/promises')
      const rename = files.rename
      let seen = 0
      files.rename = async (from, to) => {
        const isDocument = String(to).includes(dir) && !String(to).includes('.ieumoffice')
        const isEnd = isDocument && ++seen === nth
        const end = () => process.kill(process.pid, 'SIGKILL')
        if (isEnd && moment === 'before') end()
        await rename(from, to)
        if (isEnd) end()
      }
    },
    [NAME, count, when] as const,
  )

test('an app that ends in the middle of an alignment leaves every document whole', async () => {
  test.setTimeout(400_000)
  const own = 'killed'
  const world = await linkedProject(own)
  const { dir, day } = world
  let [launched, tab]: [LaunchedApp, Page] = [world, world.tab]
  const project = await idOf(tab)
  try {
    await moveDay(tab, day, '2027-03-21')
    for (const [count, when] of [
      [1, 'before'],
      [4, 'before'],
      [4, 'after'],
      [8, 'after'],
    ] as const) {
      const preview = await ask(tab, 'preview', {})
      if (preview.status !== 'ok') throw new Error('no preview')
      const placeIds = preview.documents.flatMap(({ places }) => places.map(({ id }) => id))
      await endAt(launched.app, count, when)
      const ended = launched.app.waitForEvent('close')
      await ask(tab, 'apply', { previewId: preview.previewId, placeIds }).catch(() => undefined)
      await ended

      ;({ launched, tab } = await startAgain(own, project))
      await counted(tab)
      let aligned = 0
      for (const path of MADE) {
        const changes = await ask(tab, 'changes', { path })
        const isAligned = !(await same(dir, path))
        const about = `${path}, ended ${when} ${count}`
        expect(changes?.runs.length ?? 0, about).toBe(isAligned ? 1 : 0)
        if (!isAligned) continue
        aligned++
        expect(await textOf(join(dir, path), WORK), about).toContain(ALIGNED[path])
        expect(await ask(tab, 'revert', { path, force: false }), about).toEqual({ status: 'ok' })
        expect(await same(dir, path), about).toBe(true)
      }
      expect(aligned).toBe(when === 'before' ? count - 1 : count)
      // new bytes that never came to their place lie beside it, as after any save that is cut off
      const left = (await readdir(dir)).filter((name) => !name.startsWith('.'))
      expect(left.sort()).toEqual([...MADE, LAST_YEAR].sort())
    }
  } finally {
    await finish(launched)
  }
})

test('after a crash the tab of the project comes back with the documents', async () => {
  test.setTimeout(180_000)
  const own = 'crash'
  const world = await linkedProject(own)
  await openDocument(world.app, world.page, world.dir, POST)
  // the tabs that are open are written down a moment later
  await world.page.waitForTimeout(3_000)
  await hardKill(world)
  const launched = await launchShell({
    userDataDir: join(PF_ROOT, RUN, own, 'userdata'),
    lang: 'ko',
    videoDir: 'project-bundle',
    recordVideo: false,
  })
  try {
    const page = await homeOf(launched.app)
    const tabs = page.locator('.tab-bar .tab-item:not(.tab-home)')
    await expect(tabs).toHaveCount(2)
    await expect(tabs.first()).toContainText(NAME)
    await tabs.first().click()
    const tab = await projectTab(launched.app, NAME)
    await expect(row(tab, PLAN)).toBeVisible()
  } finally {
    await finish(launched)
  }
})

for (const uiScale of [1, 1.5]) {
  test(`the line above a document stands over it alone at ${uiScale * 100}%`, async () => {
    test.setTimeout(180_000)
    const own = `line-${uiScale}`
    const world = await linkedProject(own, { uiScale })
    const { app, page, tab, dir } = world
    try {
      await openDocument(app, page, dir, POST)
      const word = await openDocument(app, page, dir, NOTICE)
      const [post] = (await tabsOf(page)).filter((each) => isFile(each, POST))
      await splitWith(app, page, post!.id)
      await expect.poll(async () => (await viewsOf(app)).length).toBe(2)
      const boundsOf = async (part: string) =>
        (await viewsOf(app)).find(({ url }) => url.includes(part))!.bounds
      const [wasWord, wasPost] = [await boundsOf('://docs/'), await boundsOf('://markdown/')]

      await retype(word, '일시: 2027년 3월 28일(일) 오후 2시')
      await save(app, word, NOTICE)
      const line = page.locator('.save-notice-line')
      await expect(line).toHaveCount(1, { timeout: 20_000 })
      await expect(line).toContainText(`${NAME}의 다른 문서`)
      await expect.poll(async () => (await boundsOf('://docs/')).y).toBeGreaterThan(wasWord.y)
      // the document begins where its line ends, and the one beside it did not move
      const box = (await line.boundingBox())!
      const now = await boundsOf('://docs/')
      expect(Math.abs(box.y - wasWord.y)).toBeLessThanOrEqual(1)
      expect(Math.abs(box.y + box.height - now.y)).toBeLessThanOrEqual(1)
      expect(Math.abs(box.x - wasWord.x)).toBeLessThanOrEqual(1)
      expect(Math.abs(box.width - wasWord.width)).toBeLessThanOrEqual(1)
      expect(now.y + now.height).toBe(wasWord.y + wasWord.height)
      expect(await boundsOf('://markdown/')).toEqual(wasPost)
      await writeFile(shotPath(`line-${uiScale}`), await windowPicture(app, page))

      // the keyboard finds the line and goes back to the document from it
      await app.evaluate(({ webContents }) => {
        const contents = webContents
          .getAllWebContents()
          .find((c) => c.getURL().includes('://docs/'))
        const key = {
          type: 'keyDown',
          key: 'F6',
          control: true,
          meta: false,
          shift: false,
          alt: false,
        }
        contents!.emit('before-input-event', { preventDefault: () => undefined }, key)
      })
      const align = line.getByRole('button', { name: '맞출 곳 보기' })
      await expect(align).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(line).toHaveCount(1)

      // closed without an answer, the document is again where it was and the tab still asks
      await line.getByRole('button', { name: '닫기' }).click()
      await expect(line).toHaveCount(0)
      expect(await boundsOf('://docs/')).toEqual(wasWord)
      await expect
        .poll(async () => {
          const { made } = await counted(tab)
          return made.find(({ path }) => path === NOTICE)?.state.kind
        })
        .toBe('differs')
      expect(await ask(tab, 'answerDiffers', { path: NOTICE, answer: 'keep' })).toEqual({
        status: 'ok',
      })
      const left = (await counted(tab)).made.find(({ path }) => path === NOTICE)
      expect(left?.state.kind).toBe('idle')
    } catch (error) {
      await shotOfAll(app)
      throw error
    } finally {
      await finish(world)
    }
  })
}

/** Holds the moment in which a document is put in place until `letGo` is called */
const holdWriting = (app: ElectronApplication) =>
  app.evaluate((_electron, dir) => {
    const files = process.getBuiltinModule('node:fs/promises')
    const rename = files.rename
    const held = globalThis as { __held?: boolean; __letGo?: () => void }
    const free = new Promise<void>((resolve) => (held.__letGo = resolve))
    files.rename = async (from, to) => {
      if (String(to).includes(dir) && !String(to).includes('.ieumoffice') && !held.__held) {
        held.__held = true
        await free
      }
      return rename(from, to)
    }
  }, NAME)
const isHeld = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as { __held?: boolean }).__held === true)
const letGo = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as { __letGo?: () => void }).__letGo!())

for (const name of [REPORT, BUDGET, DECK, NOTICE, POST] as const) {
  test(`${name}: what is typed and saved while it is aligned is not lost`, async () => {
    test.setTimeout(180_000)
    const world = await linkedProject(`waiting-${MADE.indexOf(name)}`)
    const { app, page, tab, dir, day } = world
    const file = join(dir, name)
    try {
      const editor = await openDocument(app, page, dir, name)
      await moveDay(tab, day, '2027-03-21')
      await holdWriting(app)
      const aligning = alignAll(tab, { path: name })
      await expect.poll(() => isHeld(app)).toBe(true)
      await edit(editor, name)
      const saving = save(app, editor, name).catch(() => undefined)
      await page.waitForTimeout(1_500)
      await letGo(app)
      const result = (await aligning).get(name)!
      await saving
      await page.waitForTimeout(3_000)
      const text = await textOf(file, WORK)
      if (name === NOTICE || name === POST) {
        // these see that their file is another one, and ask: the words stay in the editor, and
        // the alignment gives way to them
        expect(result).toMatchObject({ changed: 0, refused: 'unsaved' })
        expect(text).not.toContain(ALIGNED[name])
        expect((await recorded(app)).boxes).toHaveLength(1)
        await expect(editor.getByText(EDITED).first()).toBeVisible()
        await save(app, editor, name)
        await expect.poll(() => textOf(file, WORK)).toContain(EDITED)
      } else {
        // the others write what the person has: the alignment says that it did not come through
        expect(result).toMatchObject({ changed: 0, refused: 'changed-since' })
        expect(result.left.old).toHaveLength(1)
        expect(text).not.toContain(ALIGNED[name])
        if (name === DECK) expect(await slidesIn(file)).toBe(2)
        else expect(text).toContain(EDITED)
      }
    } catch (error) {
      await shotOfAll(app)
      throw error
    } finally {
      await finish(world)
    }
  })
}

const PROPOSE = 'project_propose_shared'
const propose = (value: string) => ({
  toolCalls: [
    {
      id: `p-${value}`,
      name: PROPOSE,
      input: { changes: [{ name: '날짜', kind: 'date', value, from: REPORT }] },
    },
  ],
})

/** In an editor's AI panel or the one of the project's tab */
async function send(page: Page, text: string): Promise<void> {
  const panel = page.locator('.ai-composer, .kb-ask').first()
  const field = panel.locator('textarea')
  await field.fill(text)
  await expect(field).toHaveValue(text)
  await panel.locator('.ai-send-btn').click()
}

test('6. an AI proposes a value, and the person decides', async () => {
  test.setTimeout(180_000)
  const world = await linkedProject('card')
  const { app, tab, dir } = world
  try {
    const bundle = join(dir, '.ieumoffice', 'bundle.json')
    const before = await readFile(bundle, 'utf8')
    await queueTurns(app, [propose('2027-03-28'), { text: '카드를 보고 정해 주세요.' }])
    await send(tab, '회의 녹음을 읽고 문서에 맞춰 줘')
    const card = tab.locator('.proposal-card')
    await expect(card).toContainText('2027년 3월 28일(일)')
    await expect(tab.getByText('카드를 보고 정해 주세요.')).toBeVisible()
    const { streams } = await recorded(app)
    expect(streams).toHaveLength(2)
    expect(streams[0]).toContain('날짜: 2027-03-13')
    expect(await readFile(bundle, 'utf8')).toBe(before)
    for (const name of MADE) expect(await same(dir, name), name).toBe(true)

    await card.getByRole('button', { name: '바꾸고 맞출 곳 보기' }).click()
    await expect(tab.getByRole('button', { name: `${MADE.length}곳 맞추기` })).toBeVisible()
    for (const name of MADE) expect(await same(dir, name), name).toBe(true)
    await tab.getByRole('button', { name: `${MADE.length}곳 맞추기` }).click()
    await expect(tab.getByRole('heading', { name: `맞춤 ${MADE.length}` })).toBeVisible({
      timeout: 30_000,
    })
    expect(await textOf(join(dir, NOTICE), WORK)).toContain('2027년 3월 28일(일)')
    await expect(card).toContainText('반영함')
  } catch (error) {
    await shotOfAll(app)
    throw error
  } finally {
    await finish(world)
  }
})

test('what a document hides goes into no request, saved or not', async () => {
  test.setTimeout(180_000)
  const world = await linkedProject('hidden')
  const { app, page, tab, dir } = world
  /** What the AI was sent for this question */
  const asked = async (window: Page, text: string): Promise<string> => {
    const before = (await recorded(app)).streams.length
    await send(window, text)
    await expect.poll(async () => (await recorded(app)).streams.length).toBeGreaterThan(before)
    return (await recorded(app)).streams[before]!
  }
  const isWithheld = (request: string) => {
    expect(request).toContain('it is not included in this request')
    expect(request).not.toContain('2027-03-13')
  }
  try {
    expect(await asked(tab, '언제야?')).toContain('날짜: 2027-03-13')
    const first = await openDocument(app, page, dir, POST)
    expect(await asked(first, '언제야?')).toContain('날짜: 2027-03-13')
    // hiding is a thing one turns on in this editor
    await first.evaluate(() => localStorage.setItem('mdapp.redact', '1'))
    const [own] = (await tabsOf(page)).filter((each) => isFile(each, POST))
    await closeTab(page, own!.id)
    await expect.poll(async () => (await pagesOf(app, POST)).length).toBe(0)
    const editor = await openDocument(app, page, dir, POST)

    // the person hides a word in the document, and has not saved that
    await editor.locator('.doc-editor').getByText('시민회관').first().click({ clickCount: 3 })
    await editor.locator('.doc-editor').getByText('시민회관').first().click({ button: 'right' })
    await editor.getByText('선택한 부분을 AI에서 숨기기').first().click()
    await editor.getByRole('dialog').getByRole('button').last().click()
    // the document takes the keyboard back a frame later, and would take the question with it
    await expect(editor.locator('.doc-editor').first()).toBeFocused()
    isWithheld(await asked(editor, '다시, 언제야?'))
    isWithheld(await asked(tab, '다시, 언제야?'))

    // once it is saved everybody knows which value it is about: this one goes with its name
    await save(app, editor, POST)
    await expect.poll(async () => (await counted(tab)).shared[0]?.heldBack?.path).toBe(POST)
    const request = await asked(tab, '또, 언제야?')
    expect(request).not.toContain('2027-03-13')
    expect(request).not.toContain('- 날짜')
  } catch (error) {
    await shotOfAll(app)
    throw error
  } finally {
    await finish(world)
  }
})

/** What every page showed when a walk broke off */
async function shotOfAll(app: ElectronApplication): Promise<void> {
  for (const [n, page] of app.windows().entries()) await shot(page, `${RUN}-${n}`).catch(() => {})
}
