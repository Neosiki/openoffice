import { spawn } from 'node:child_process'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { hardKill } from './helpers'
import {
  edit,
  EDITED,
  isFile,
  newPage,
  NOTICE,
  openDocument,
  pagesOf,
  PLAN,
  POST,
  save,
  tabsOf,
  textOf,
  type Made,
} from './project-bundle-lib'
import { projectTab } from './project-folder-user-lib'
import {
  changing,
  editWalks,
  keptBases,
  NAME,
  startChanges,
  times,
  toEdit,
  untilChanged,
  untilState,
} from './project-edit-lib'
import { answerNextBox, boxesOf, chatLine, row, until } from './project-work-lib'

/**
 * Documents a person has open while the AI of a project changes them: the line above them, what
 * their changes wait for, and a save in the moment in which the changes go in
 * (project-edit.spec.ts has the straight way).
 */

const BUFFET = '점심은 뷔페로 드립니다.'
const { ai, workDir, inProject } = editWalks('edit-open')

const addsLunch = changing((at) => [{ after: at('문의는 전화로'), add: [BUFFET] }])
const addsToPost = changing((at) => [{ after: at('만나요'), add: [BUFFET] }])

const lineAbove = (page: Page) => page.locator('.save-notice-line')
const tabOf = async (page: Page, name: Made) => {
  const own = (await tabsOf(page)).find((each) => isFile(each, name))
  if (!own) throw new Error(`no tab shows ${name}`)
  return { id: own.id, item: page.locator('.tab-bar .tab-item', { hasText: own.title }).first() }
}

test('the line above an open document stops the work and leads to the changes', () =>
  inProject('line', async (world) => {
    const { app, page, tab, dir } = world
    const file = () => textOf(join(dir, NOTICE), workDir)
    const bar = lineAbove(page)
    ai.writers.set(NOTICE, addsLunch)
    await openDocument(app, page, dir, NOTICE)
    const document = await tabOf(page, NOTICE)

    await test.step('stopped above the document', async () => {
      ai.hold(NOTICE)
      await startChanges(world, [toEdit(NOTICE)])
      await document.item.click()
      await expect(bar).toContainText('AI가 이 문서를 고치고 있습니다.')
      await bar.getByRole('button', { name: '멈추기' }).click()
      await expect(bar).toHaveCount(0)
      await until(tab, NOTICE, 'stopped')
      expect(await file()).not.toContain(BUFFET)
      ai.release(NOTICE)
    })

    await test.step('ready, it says that a save is waited for, and can still be stopped', async () => {
      ai.hold(NOTICE)
      await tab.getByRole('button', { name: `이어서 하기: ${NOTICE}` }).click()
      await expect.poll(() => ai.underWay()).toEqual([NOTICE])
      const [word] = await pagesOf(app, NOTICE)
      await edit(word!, NOTICE)
      ai.release(NOTICE)
      await expect(bar).toContainText('저장하시면 넣습니다.')
      await bar.getByRole('button', { name: '멈추기' }).click()
      await until(tab, NOTICE, 'stopped')
      await expect(bar).toHaveCount(0)
      await save(app, word!, NOTICE)
      await expect.poll(file).toContain(EDITED)
      expect(await file()).not.toContain(BUFFET)
    })

    await test.step('changed while the project has no tab, it opens one at the changes', async () => {
      const before = new Set(await pagesOf(app, NOTICE))
      ai.hold(NOTICE)
      await tab.getByRole('button', { name: `이어서 하기: ${NOTICE}` }).click()
      const own = page.locator('.tab-bar .tab-item:not(.tab-home)', { hasText: NAME }).first()
      await own.locator('.tab-close').click()
      await expect(own).toHaveCount(0)
      ai.release(NOTICE)
      await newPage(app, NOTICE, before)
      await expect(bar).toContainText('AI가 1곳을 고치고 문서를 다시 열었습니다.')
      await bar.getByRole('button', { name: '고친 곳 확인' }).click()
      const again = await projectTab(app, NAME)
      await expect(again.getByRole('heading', { name: `${NOTICE}에서 고친 곳 1` })).toBeVisible()
      await expect(bar).toHaveCount(0)
      expect(await file()).toContain(EDITED)
      expect(times(await file(), BUFFET)).toBe(1)
    })
  }))

/** Opens the file as Word does: others may read it, and not write. The call that comes back lets go */
async function holdFile(path: string): Promise<() => Promise<void>> {
  const script = `$f=[IO.File]::Open($env:HOLD,'Open','ReadWrite','Read');'held';[Console]::In.ReadLine()|Out-Null;$f.Close()`
  const child = spawn('powershell.exe', ['-NoProfile', '-Command', script], {
    env: { ...process.env, HOLD: path },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  await new Promise<void>((done) => child.stdout.once('data', () => done()))
  return async () => {
    const ended = new Promise((done) => child.once('exit', done))
    child.stdin.end('\n')
    await ended
  }
}

test('changes wait for another program and for a window of its own, and go on by themselves', () => {
  test.skip(process.platform !== 'win32', 'another system lets a file be replaced that is open')
  return inProject('waits', async (world) => {
    const { app, page, tab, dir, userDataDir } = world
    const file = (name: string) => textOf(join(dir, name), workDir)
    ai.writers.set(NOTICE, addsLunch)
    ai.writers.set(POST, addsToPost)
    ai.writers.set(
      PLAN,
      changing((at) => [{ at: at('작년 행사는'), text: BUFFET }]),
    )
    const letGo = await holdFile(join(dir, PLAN))
    await openDocument(app, page, dir, POST)
    const { id } = await tabOf(page, POST)
    await page.evaluate(
      (own) =>
        (
          window as unknown as { aiOfficeTabs: { detach(id: string): Promise<void> } }
        ).aiOfficeTabs.detach(own),
      id,
    )
    ai.hold(NOTICE)
    await startChanges(
      world,
      [PLAN, POST, NOTICE].map((name) => toEdit(name)),
    )
    await expect.poll(() => ai.underWay()).toEqual([NOTICE])
    const letGoOfNotice = await holdFile(join(dir, NOTICE))
    ai.release(NOTICE)
    await expect(row(tab, PLAN)).toContainText('다른 프로그램이 이 문서를 열어 두었습니다. 닫으면')
    await expect(row(tab, POST)).toContainText('따로 연 창에 있습니다. 그 창을 닫으면 시작합니다')
    await untilState(tab, NOTICE, { kind: 'waiting', for: { how: 'held', ready: true } })
    await expect(row(tab, NOTICE)).toContainText('다른 프로그램이 이 문서를 닫으면 넣습니다')
    await expect(chatLine(tab, '따로 연 창에 있어 기다립니다.')).toBeVisible()
    // nothing of these was sent or written while they are held
    expect([PLAN, POST].flatMap((name) => ai.of(name))).toEqual([])
    for (const name of [PLAN, POST, NOTICE]) expect(await file(name)).not.toContain(BUFFET)

    await Promise.all([letGo(), letGoOfNotice()])
    await untilChanged(tab, PLAN, 1)
    await untilChanged(tab, NOTICE, 1)
    await app.evaluate(({ BrowserWindow }) => {
      for (const window of BrowserWindow.getAllWindows()) {
        if (window.webContents.getURL().includes('/shell/')) continue
        window.close()
      }
    })
    await untilChanged(tab, POST, 1)
    for (const name of [PLAN, POST, NOTICE]) expect(times(await file(name), BUFFET)).toBe(1)
    await expect.poll(() => keptBases(userDataDir)).toEqual([])
  })
})

test('changes wait until the person decided about a recovery copy', () =>
  inProject('recovery', async (world, again) => {
    const { app, page, tab, dir, userDataDir } = world
    const file = () => textOf(join(dir, POST), workDir)
    ai.writers.set(POST, addsToPost)
    const post = await openDocument(app, page, dir, POST)
    await edit(post, POST)
    const copies = () => readdir(join(userDataDir, 'markdown-autosave')).catch(() => [])
    await expect.poll(copies, { timeout: 90_000 }).toContainEqual(expect.stringMatching(/meta/))
    // the document is open: its own copy is no question to anybody
    await startChanges(world, [toEdit(POST)])
    await expect(row(tab, POST)).toContainText('저장하지 않은 변경이 있습니다.')
    // the tab in front would be opened again by itself
    await page.locator('.tab-bar .tab-home').click()
    await page.waitForTimeout(2_000)
    await hardKill(world)

    const now = await again(true)
    await now.tab.getByRole('button', { name: `이어서 하기: ${POST}` }).click()
    await expect(row(now.tab, POST)).toContainText('복구할 내용이 있습니다.')
    expect(ai.of(POST)).toEqual([])
    // the question about the copy, asked when the document is opened: do not restore it
    await answerNextBox(now.app, 1)
    await row(now.tab, POST)
      .getByRole('button', { name: `문서 열기: ${POST}` })
      .click()
    await untilChanged(now.tab, POST, 1)
    expect(await boxesOf(now.app)).toHaveLength(1)
    expect(await file()).not.toContain(EDITED)
    expect(times(await file(), BUFFET)).toBe(1)
  }))

/** The app's next replacing of this file stands still until `goOn`, as on a slow disk */
async function stall(app: ElectronApplication, path: string) {
  await app.evaluate((_electron, target) => {
    const fs = process.getBuiltinModule('node:fs/promises')
    const g = globalThis as { e2eStalled?: boolean; e2eGoOn?: () => void }
    const rename = fs.rename
    g.e2eStalled = false
    fs.rename = async (from, to) => {
      if (String(to) === target) {
        fs.rename = rename
        g.e2eStalled = true
        await new Promise<void>((done) => (g.e2eGoOn = done))
      }
      return rename(from, to)
    }
  }, path)
  return {
    isStalled: () =>
      app.evaluate(() => (globalThis as { e2eStalled?: boolean }).e2eStalled === true),
    goOn: () => app.evaluate(() => (globalThis as { e2eGoOn?: () => void }).e2eGoOn!()),
  }
}

/** What the editor answers when its save meets the changes: the person writes over them, or not yet */
const ANSWERS = { over: 0, 'not yet': 1 } as const

for (const name of [NOTICE, POST] as const) {
  for (const [said, button] of Object.entries(ANSWERS)) {
    test(`a save while the changes go into ${name} loses nothing, answered with "${said}"`, () =>
      inProject(`race-${name === NOTICE ? 'word' : 'md'}-${button}`, async (world) => {
        const { app, page, tab, dir, userDataDir } = world
        const file = () => textOf(join(dir, name), workDir)
        ai.writers.set(name, name === NOTICE ? addsLunch : addsToPost)
        const own = await openDocument(app, page, dir, name)
        const write = await stall(app, join(dir, name))
        await startChanges(world, [toEdit(name)])
        await expect.poll(write.isStalled).toBe(true)
        await (await tabOf(page, name)).item.click()
        await edit(own, name)
        await answerNextBox(app, button)
        await save(app, own, name)
        await page.waitForTimeout(500)
        await write.goOn()
        if (button === ANSWERS['not yet']) {
          await untilState(tab, name, { kind: 'waiting', for: { how: 'unsaved', ready: true } })
          await expect(lineAbove(page)).toContainText('저장하시면 넣습니다.')
          await expect(own.getByText(EDITED).first()).toBeVisible()
          expect(await file()).not.toContain(BUFFET)
          await save(app, own, name)
        }
        await untilChanged(tab, name, 1)
        const text = await file()
        expect([times(text, EDITED), times(text, BUFFET)]).toEqual([1, 1])
        await expect(lineAbove(page)).toContainText('AI가 1곳을 고치고 문서를 다시 열었습니다.')
        const shown = async () => {
          const texts = await Promise.all(
            (await pagesOf(app, name)).map((each) => each.locator('body').innerText()),
          )
          return texts.some((each) => each.includes(EDITED) && each.includes(BUFFET))
        }
        await expect.poll(shown, { timeout: 30_000 }).toBe(true)
        expect((await boxesOf(app)).length).toBeLessThanOrEqual(1)
        await expect.poll(() => keptBases(userDataDir)).toEqual([])
      }))
  }
}
