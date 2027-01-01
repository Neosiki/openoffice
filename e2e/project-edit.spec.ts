import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import {
  ask,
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
} from './project-bundle-lib'
import { showProjectTab } from './project-folder-user-lib'
import {
  changing,
  editWalks,
  keptBases,
  lookAt,
  NAME,
  startChanges,
  times,
  toCopy,
  toEdit,
  untilChanged,
} from './project-edit-lib'
import { chatLine, handOver, press, row, until } from './project-work-lib'

/**
 * Documents that exist and are changed by the AI of a project, in the built app: from the
 * person's message to the file, whether it is closed, open or not saved. The model is a server
 * of this test (project-work-ai.ts).
 */

const { ai, workDir, inProject } = editWalks('edit')

const BUFFET = '점심은 뷔페로 드립니다.'
const MAIL = '문의는 이메일로 받습니다.'

const addsLunch = changing((at) => [
  { at: at('문의는 전화로'), text: MAIL },
  { after: at('문의는 전화로'), add: [BUFFET] },
])

test('three documents are changed: closed, open, and open with changes nobody saved', () =>
  inProject('three', async (world) => {
    const { app, page, tab, dir, userDataDir } = world
    const file = (name: string) => textOf(join(dir, name), workDir)
    ai.writers.set(
      PLAN,
      changing((at) => [
        { at: at('작년 행사는'), text: `작년 행사는 2026년 3월 13일이었다. ${BUFFET}` },
      ]),
    )
    ai.writers.set(NOTICE, addsLunch)
    ai.writers.set(
      POST,
      changing((at) => [{ after: at('만나요'), add: [BUFFET] }]),
    )
    const post = await openDocument(app, page, dir, POST)
    await edit(post, POST)
    await openDocument(app, page, dir, NOTICE)
    const before = new Set(await pagesOf(app, NOTICE))
    ai.hold(NOTICE)

    await test.step('the plan names them and says that a copy is kept', async () => {
      await handOver(
        world,
        [PLAN, NOTICE, POST].map((name) => toEdit(name)),
      )
      await showProjectTab(page, NAME)
      const plan = tab.locator('.work-plan')
      await expect(plan).toContainText('고칠 문서 3개')
      await expect(plan).toContainText('고치기 전 사본을 남깁니다.')
      await expect(plan).toContainText('있는 문서를 고칠 때는 늘 먼저 보여 줍니다.')
      await expect(plan.locator('.work-planned').first()).toContainText('점심을 뷔페로 바꿈')
      expect(ai.turns.filter(({ kind }) => kind === 'document')).toHaveLength(0)
      await press(tab, '시작')
    })

    await test.step('the closed one is changed', async () => {
      await until(tab, PLAN, 'done')
      expect(await file(PLAN)).toContain(BUFFET)
      await expect(row(tab, PLAN)).toContainText('고친 곳 1')
      await expect(chatLine(tab, `${PLAN}에서 1곳을 고쳤습니다.`)).toBeVisible()
    })

    const bar = page.locator('.save-notice-line')
    await test.step('above the open one stands that the AI is at it', async () => {
      await expect(row(tab, NOTICE)).toContainText('AI가 고치는 중')
      await expect(bar).toHaveCount(0)
      const [own] = (await tabsOf(page)).filter((each) => isFile(each, NOTICE))
      await page.locator('.tab-bar .tab-item', { hasText: own!.title }).first().click()
      await expect(bar).toContainText('AI가 이 문서를 고치고 있습니다.')
      await expect(bar.getByRole('button', { name: '멈추기' })).toBeVisible()
    })

    await test.step('it is opened again with the new text, and leads to the changes', async () => {
      ai.release(NOTICE)
      const again = await newPage(app, NOTICE, before)
      await expect(again.getByText(BUFFET).first()).toBeVisible()
      await expect(again.locator('.ai-changed').first()).toBeVisible()
      await expect(bar).toContainText('AI가 2곳을 고치고 문서를 다시 열었습니다.')
      await bar.getByRole('button', { name: '고친 곳 확인' }).click()
      await expect(tab.getByRole('heading', { name: `${NOTICE}에서 고친 곳 2` })).toBeVisible()
      await expect(tab.locator('ins', { hasText: BUFFET })).toBeVisible()
      await expect(
        tab.getByRole('heading', { name: 'AI가 고침: 점심을 뷔페로 바꿈' }),
      ).toBeVisible()
      await expect(bar).toHaveCount(0)
      const text = await file(NOTICE)
      expect([times(text, BUFFET), times(text, MAIL), times(text, '전화로')]).toEqual([1, 1, 0])
      await press(tab, '확인함')
      await expect(row(tab, NOTICE)).not.toContainText('고친 곳')
      await expect(row(tab, NOTICE)).toContainText('고침')
    })

    await test.step('the one that is not saved waits, and goes on after the save', async () => {
      await expect(row(tab, POST)).toContainText(
        '저장하지 않은 변경이 있습니다. 저장하면 시작합니다',
      )
      await expect(chatLine(tab, '저장하지 않은 변경이 있어 기다립니다.')).toBeVisible()
      expect(await file(POST)).not.toContain(BUFFET)
      expect(ai.of(POST)).toHaveLength(0)
      await row(tab, POST)
        .getByRole('button', { name: `문서 열기: ${POST}` })
        .click()
      await save(app, post, POST)
      await untilChanged(tab, POST, 1)
      const text = await file(POST)
      expect(text).toContain(EDITED)
      expect(times(text, BUFFET)).toBe(1)
      await expect(chatLine(tab, '문서 3개를 모두 고쳤습니다.')).toBeVisible()
    })
    await expect.poll(() => keptBases(userDataDir)).toEqual([])
  }))

test('what the person writes and saves meanwhile stays, until they take the other text', () =>
  inProject('meanwhile', async (world) => {
    const { app, page, tab, dir } = world
    const file = () => textOf(join(dir, NOTICE), workDir)
    ai.writers.set(NOTICE, addsLunch)
    const word = await openDocument(app, page, dir, NOTICE)
    ai.hold(NOTICE)
    await startChanges(world, [toEdit(NOTICE)])
    await expect.poll(() => ai.underWay()).toEqual([NOTICE])
    await edit(word, NOTICE)
    await save(app, word, NOTICE)
    await expect.poll(file).toContain(EDITED)
    ai.release(NOTICE)
    await untilChanged(tab, NOTICE, 1, 1)
    const own = `문의는 전화로 받습니다.${EDITED}`
    expect(await file()).toContain(own)
    expect(await file()).toContain(BUFFET)
    expect(await file()).not.toContain(MAIL)

    await showProjectTab(page, NAME)
    await expect(row(tab, NOTICE)).toContainText('직접 고치신 1곳은 그대로 두었습니다')
    await expect(chatLine(tab, '직접 고치신 1곳은 넣지 않았습니다.')).toBeVisible()
    await lookAt(tab, NOTICE)
    const left = tab.getByRole('region', { name: '넣지 않은 곳' })
    await expect(left).toContainText(`지금 글: ${own}`)
    await expect(left).toContainText(`AI가 쓴 글: ${MAIL}`)
    await left.getByRole('button', { name: /^AI가 쓴 글로 바꾸기/ }).click()
    await expect(tab.getByText('AI가 쓴 글로 바꿨습니다.')).toBeVisible()
    await expect(left).toHaveCount(0)
    const text = await file()
    expect([times(text, MAIL), times(text, BUFFET), times(text, EDITED)]).toEqual([1, 1, 0])
    await press(tab, '확인함')
    // nothing is kept of what was checked
    await expect.poll(() => ask(tab, 'changes', { path: NOTICE })).toBeNull()
  }))

test('changes are taken back, also after the person wrote on', () =>
  inProject('back', async (world) => {
    const { app, page, tab, dir } = world
    const path = join(dir, NOTICE)
    const first = await readFile(path)
    ai.writers.set(NOTICE, addsLunch)
    await startChanges(world, [toEdit(NOTICE)])
    await untilChanged(tab, NOTICE, 2)
    await lookAt(tab, NOTICE)
    await press(tab, '되돌리기')
    await expect(tab.getByText('고치기 전으로 되돌렸습니다.')).toBeVisible()
    expect(await readFile(path)).toEqual(first)
    await press(tab, '되돌리기 취소')
    await expect(tab.getByText('되돌리기를 취소했습니다.')).toBeVisible()
    expect(await textOf(path, workDir)).toContain(BUFFET)

    const word = await openDocument(app, page, dir, NOTICE)
    await word.getByText(BUFFET).first().click()
    await word.keyboard.press('End')
    await word.keyboard.type(EDITED)
    await save(app, word, NOTICE)
    await expect.poll(() => textOf(path, workDir)).toContain(BUFFET + EDITED)
    await showProjectTab(page, NAME)
    await press(tab, '되돌리기')
    await expect(tab.getByText('그 뒤에 고친 내용도 사라집니다.').first()).toBeVisible()
    await press(tab, '그만두기')
    expect(await textOf(path, workDir)).toContain(EDITED)
    await press(tab, '되돌리기')
    // the second one of a double click would answer nothing
    await tab.waitForTimeout(600)
    await press(tab, '되돌리기')
    await expect(tab.getByText('고치기 전으로 되돌렸습니다.')).toBeVisible()
    expect(await readFile(path)).toEqual(first)
  }))

test('a copy is changed under its own name, and the old document keeps every byte', () =>
  inProject('copy', async (world) => {
    const { tab, dir } = world
    const old = join(dir, '작년 결과.docx')
    const before = await readFile(old)
    const [name, other] = ['올해 결과.docx', '올해 요약.docx'] as const
    ai.writers.set(
      name,
      changing((at) => [{ at: at('올해는 2027년'), text: '올해는 2027년 3월 20일에 열었다.' }]),
    )
    await handOver(world, [
      toCopy('작년 결과.docx', '올해 결과'),
      toCopy('작년 결과.docx', '올해 요약'),
    ])
    const plan = tab.locator('.work-plan')
    await expect(plan).toContainText('작년 결과.docx를 복사해 고침. 서식, 표, 그림은 그대로 둠')
    await tab.getByRole('combobox', { name: `만드는 방법: ${other}` }).selectOption('new')
    await press(tab, '시작')
    for (const each of [name, other]) await until(tab, each, 'done')
    expect(await readFile(old)).toEqual(before)
    const text = await textOf(join(dir, name), workDir)
    expect(text).toContain('작년 결과 보고')
    expect(text).toContain('3월 20일에 열었다')
    expect(text).not.toContain('3월 13일')
    // that one was written anew
    expect(await textOf(join(dir, other), workDir)).toContain('첫 부분입니다')
    await expect(row(tab, name)).toContainText('작년 결과를 복사해 만듦')
  }))
