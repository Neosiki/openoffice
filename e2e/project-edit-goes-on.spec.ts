import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { hardKill } from './helpers'
import {
  BUDGET,
  DECK,
  edit,
  EDITED,
  LAST_YEAR,
  NOTICE,
  openDocument,
  PLAN,
  POST,
  save,
  textOf,
} from './project-bundle-lib'
import { showProjectTab } from './project-folder-user-lib'
import {
  changing,
  editWalks,
  keptBases,
  lookAt,
  NAME,
  rewritePart,
  setReadOnly,
  stale,
  startChanges,
  times,
  toCopy,
  toEdit,
  untilChanged,
  untilKept,
  untilState,
} from './project-edit-lib'
import { call } from './project-work-ai'
import { focused, handOver, notice, press, row, tabTo, until } from './project-work-lib'

/**
 * Changes of documents that exist, when something comes between: a source that changes later,
 * a stop, an app that ends, and documents that may not be changed (project-edit.spec.ts has
 * the straight way).
 */

const MEMO = '예산 메모.md'
const BUFFET = '점심은 뷔페로 드립니다.'

const memoOf = (sum: string) => `# 예산 메모\n\n식비는 ${sum}이다.\n`
const { ai, workDir, inProject } = editWalks('edit-on', { [MEMO]: memoOf('250,000원') })

const addsLunch = changing((at) => [{ after: at('문의는 전화로'), add: [BUFFET] }])

test('a source that changed is told, and is left or brought into the document', () =>
  inProject('changed', async (world) => {
    const { page, tab, dir } = world
    const file = () => textOf(join(dir, NOTICE), workDir)
    const costs = (sum: string) =>
      changing(
        (at) => [{ at: at('문의는 전화로'), text: `문의는 전화로 받습니다. 식비 ${sum}` }],
        [MEMO],
      )
    ai.writers.set(NOTICE, costs('250,000원'))
    await startChanges(world, [toEdit(NOTICE)])
    await untilChanged(tab, NOTICE, 1)
    expect(await stale(tab)).toEqual([])
    // the line of the document tells one thing, and changes to look at go first
    await lookAt(tab, NOTICE)
    await press(tab, '확인함')

    /** The person writes into the source with another program and comes back to the project */
    const changeMemo = async (sum: string) => {
      await writeFile(join(dir, MEMO), memoOf(sum))
      await page.locator('.tab-bar .tab-home').click()
      await showProjectTab(page, NAME)
      await expect
        .poll(() => stale(tab), { timeout: 60_000 })
        .toEqual([{ path: NOTICE, sources: [MEMO] }])
      await expect(row(tab, NOTICE).getByRole('button', { name: /^반영하기/ })).toBeVisible()
    }
    await changeMemo('300,000원')
    await row(tab, NOTICE)
      .getByRole('button', { name: /^그대로 두기/ })
      .click()
    await expect(row(tab, NOTICE).getByRole('button', { name: /^반영하기/ })).toHaveCount(0)
    expect(await stale(tab)).toEqual([])

    await changeMemo('400,000원')
    const asked = ai.turns.length
    await row(tab, NOTICE)
      .getByRole('button', { name: /^반영하기/ })
      .click()
    const plan = tab.locator('.work-plan')
    await expect(plan).toContainText('고칠 문서 1개')
    await expect(plan).toContainText('예산 메모.md에서 바뀐 내용을 반영')
    expect(ai.turns).toHaveLength(asked)
    ai.writers.set(
      NOTICE,
      changing((at) => [
        { at: at('식비 250,000원'), text: '문의는 전화로 받습니다. 식비 400,000원' },
      ]),
    )
    await press(tab, '시작')
    await expect.poll(async () => times(await file(), '식비 400,000원')).toBe(1)
    await untilChanged(tab, NOTICE, 1)
    const { system } = ai.of(NOTICE)[ai.of(NOTICE).length - 1]!
    expect(system).toContain('- 식비는 300,000원이다.')
    expect(system).toContain('+ 식비는 400,000원이다.')
    await expect.poll(() => stale(tab)).toEqual([])
  }))

test('the keyboard alone goes from the plan to the changes and on to a source that changed', () =>
  inProject('keys', async (world) => {
    const { page, tab, dir } = world
    ai.writers.set(
      NOTICE,
      changing((at) => [{ after: at('문의는 전화로'), add: [BUFFET] }], [MEMO]),
    )
    const own = row(tab, NOTICE)
    /** Within the list the arrows go from document to document */
    const goToRow = async () => {
      await tab.locator('.project-row').first().focus()
      for (let n = 0; n < 12 && !(await focused(tab)).startsWith(NOTICE); n++) {
        await tab.keyboard.press('ArrowDown')
      }
      await expect(own).toBeFocused()
    }
    await handOver(world, [toEdit(NOTICE)], { said: '점심을 뷔페로 바꿨어.' })
    await expect(tab.locator('.work-plan')).toBeVisible()
    await tabTo(tab, /^시작$/)
    await tab.keyboard.press('Enter')
    await expect(own).toContainText('고친 곳 1', { timeout: 60_000 })
    await goToRow()
    await tabTo(tab, /^확인: /)
    await tab.keyboard.press('Enter')
    await expect.poll(() => focused(tab)).toBe(`${NOTICE}에서 고친 곳 1`)
    await tabTo(tab, /^확인함$/)
    await tab.keyboard.press('Enter')
    await expect(own).toBeFocused()

    await writeFile(join(dir, MEMO), memoOf('300,000원'))
    await page.locator('.tab-bar .tab-home').click()
    await showProjectTab(page, NAME)
    await expect(own).toContainText('그 뒤에 바뀌었습니다', { timeout: 60_000 })
    await goToRow()
    await tabTo(tab, /^반영하기/)
    await tab.keyboard.press('Enter')
    await expect.poll(() => focused(tab)).toBe('시작하기 전에 확인해 주세요')
    await tab.keyboard.press('Escape')
    await expect.poll(() => focused(tab)).toMatch(/^반영하기/)
  }))

test('stopped and gone on with, a document is changed once', () =>
  inProject('stop', async (world) => {
    const { tab, dir, userDataDir } = world
    ai.writers.set(NOTICE, ({ results, system }) => {
      if (results.length === 0) return call('read_document')
      if (results.length === 1 && !system.includes('Gathered so far')) {
        const at = Number(/^(\d+)\| 문의는/m.exec(results[0]!)![1])
        return call('change_document', { changes: [{ after: at, add: [BUFFET] }] })
      }
      // the second run is told what the first one gathered
      return results.at(-1)!.includes('End now')
        ? '다 고쳤습니다.'
        : call('change_document', { changes: [], done: true })
    })
    ai.writers.set(
      PLAN,
      changing((at) => [{ at: at('작년 행사는'), text: BUFFET }]),
    )
    let isGathered = false
    ai.gate = async ({ document, results }) => {
      if (document !== NOTICE || isGathered || results.length < 2) return
      isGathered = true
      ai.hold(NOTICE)
    }
    await startChanges(world, [toEdit(NOTICE), toEdit(PLAN)])
    await expect.poll(() => isGathered && ai.underWay()).toEqual([NOTICE])
    await expect(row(tab, NOTICE)).toContainText('AI가 고치는 중')
    await tab.getByRole('button', { name: `멈추기: ${NOTICE}` }).click()
    await until(tab, NOTICE, 'stopped')
    await until(tab, PLAN, 'done')
    await expect(row(tab, NOTICE)).toContainText('고치는 도중에 멈췄습니다')
    expect(await textOf(join(dir, NOTICE), workDir)).not.toContain(BUFFET)
    expect(await keptBases(userDataDir)).toHaveLength(1)
    ai.release(NOTICE)
    await tab.getByRole('button', { name: `이어서 하기: ${NOTICE}` }).click()
    await untilChanged(tab, NOTICE, 1)
    expect(times(await textOf(join(dir, NOTICE), workDir), BUFFET)).toBe(1)
    await expect.poll(() => keptBases(userDataDir)).toEqual([])
  }))

test('changes that are ready wait for a save, also when the app is gone in between', () =>
  inProject('killed', async (world, again) => {
    const { app, page, tab, dir, userDataDir } = world
    const text = () => textOf(join(dir, NOTICE), workDir)
    ai.writers.set(NOTICE, addsLunch)
    ai.writers.set(
      PLAN,
      changing((at) => [{ at: at('작년 행사는'), text: BUFFET }]),
    )
    const word = await openDocument(app, page, dir, NOTICE)
    ai.hold(NOTICE)
    await startChanges(world, [toEdit(NOTICE), toEdit(PLAN)])
    await expect.poll(() => ai.underWay()).toEqual([NOTICE])
    // the AI has read the document, and now the person writes
    await edit(word, NOTICE)
    ai.hold(PLAN)
    ai.release(NOTICE)
    await untilState(tab, NOTICE, { kind: 'waiting', for: { how: 'unsaved', ready: true } })
    await expect(row(tab, NOTICE)).toContainText('다 고쳤습니다. 저장하면 넣습니다')
    await expect(page.locator('.save-notice-line')).toContainText('저장하시면 넣습니다.')
    await save(app, word, NOTICE)
    await untilChanged(tab, NOTICE, 1)
    expect(await text()).toContain(EDITED)

    await expect.poll(() => ai.underWay()).toEqual([PLAN])
    // the changes are told before the end of the work is on disk, and only that outlives the app
    await untilKept(userDataDir, NOTICE, 'done')
    await hardKill(world)
    ai.release(PLAN)
    const now = await again()
    await expect(notice(now.tab)).toContainText('문서 1개가 멈춰 있습니다.')
    await expect(row(now.tab, PLAN)).toContainText('고치는 도중에 앱이 꺼졌습니다')
    expect(await textOf(join(dir, PLAN), workDir)).not.toContain(BUFFET)
    await now.tab.getByRole('button', { name: `이어서 하기: ${PLAN}` }).click()
    await untilChanged(now.tab, PLAN, 1)
    expect(times(await textOf(join(dir, PLAN), workDir), BUFFET)).toBe(1)
    expect(times(await text(), BUFFET)).toBe(1)
    await expect.poll(() => keptBases(now.userDataDir)).toEqual([])
  }))

test('documents that may not be changed are named with the reason, and nothing of them is sent', () =>
  inProject('refused', async (world) => {
    const { tab, dir } = world
    const at = (name: string) => join(dir, name)
    const hidden = '<span class="redact-span" data-redaction="" data-label="이름">김비밀</span>'
    await writeFile(at(POST), `# 홍보 글\n\n담당 ${hidden}\n`)
    await rewritePart(at(NOTICE), 'word/document.xml', (xml) =>
      xml.replace(
        /<w:r>(?:(?!<\/w:r>).)*문의는.*?<\/w:r>/s,
        '<w:ins w:id="900" w:author="A" w:date="2026-12-01T00:00:00Z">$&</w:ins>',
      ),
    )
    await setReadOnly(at(BUDGET), true)
    ai.writers.set(
      DECK,
      changing((line) => [{ at: line('시민회관'), text: '구민회관, 14:00' }]),
    )
    ai.writers.set(
      LAST_YEAR,
      changing((line) => [{ at: line('올해는'), text: '올해는 3월 20일이다.' }]),
    )
    await handOver(world, [
      ...[POST, NOTICE, BUDGET, LAST_YEAR, DECK].map((name) => toEdit(name)),
      toCopy(BUDGET, '내년 예산안'),
    ])
    const left = tab.getByRole('region', { name: '고치지 않는 문서 4개' })
    const line = (name: string) => left.locator('.work-planned', { hasText: name })
    await expect(line(POST)).toContainText('가린 곳이 있어 고치지 않습니다')
    await expect(line(NOTICE)).toContainText('변경 내용 추적이 켜져 있거나')
    await expect(line(BUDGET)).toContainText('읽기 전용 파일입니다')
    await expect(line(LAST_YEAR)).toContainText('참고 자료로 정한 문서라 고치지 않습니다')
    for (const name of [POST, NOTICE]) {
      await expect(line(name).getByRole('button', { name: `문서 열기: ${name}` })).toBeVisible()
    }
    await expect(line(BUDGET).getByRole('button')).toHaveCount(0)
    await line(LAST_YEAR)
      .getByRole('button', { name: /^만드는 문서로 옮기기/ })
      .click()
    await expect(tab.getByRole('region', { name: '고칠 문서 2개' })).toContainText(LAST_YEAR)
    await expect(tab.getByRole('region', { name: '고치지 않는 문서 3개' })).toBeVisible()
    ai.writers.set('내년 예산안.xlsx', ({ results }) =>
      results.length === 0
        ? call('read_document')
        : results.length === 1
          ? call('change_document', {
              changes: [{ sheet: '집계', cell: 'B3', value: 300000 }],
              done: true,
            })
          : '만들었습니다.',
    )
    await press(tab, '시작')
    for (const name of [DECK, LAST_YEAR, '내년 예산안.xlsx']) await until(tab, name, 'done')
    expect(await textOf(at(DECK), workDir)).toContain('구민회관')
    expect(await textOf(at(BUDGET), workDir)).toContain('250000')
    expect(await textOf(at('내년 예산안.xlsx'), workDir)).toContain('300000')
    expect(ai.turns.some(({ body }) => body.includes('김비밀'))).toBe(false)
    expect([POST, NOTICE, BUDGET].flatMap((name) => ai.of(name))).toEqual([])
    await setReadOnly(at(BUDGET), false)
  }))
