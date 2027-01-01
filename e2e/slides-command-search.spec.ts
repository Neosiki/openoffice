import { test, expect, type Page } from '@playwright/test'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  addChart,
  addElement,
  addModel3d,
  addPicture,
  addTable,
  createBlankPptx,
  openPptx,
  savePptx,
} from '@genoffice/pptx-engine'
import {
  COMMANDS,
  TAB_LABEL,
  type Command,
  type RibbonTab,
} from '../apps/slides/src/renderer/command-catalog'
import { nameIn } from '../apps/slides/src/renderer/command-search'
import { launchShell, closeAndSaveVideo, waitForPageWithUrl } from './helpers'

const INCH = 914400
const PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
/** Where on the slide to click for the tabs of each kind of object (inches) */
const OBJECTS: ReadonlyArray<[at: [number, number], tabs: RibbonTab[]]> = [
  [[2, 2], ['shapeFormat']],
  [
    [5, 1.02],
    ['tableDesign', 'tableLayout'],
  ],
  [[9, 1.3], ['chartDesign']],
  [[2, 5], ['pictureFormat']],
  [[8.4, 5.4], ['model3dFormat']],
]

async function deck(): Promise<string> {
  const opened = await openPptx(await createBlankPptx())
  const slide = opened.deck.slides[0]!
  const at = (x: number, y: number, w: number, h: number) => ({
    x: x * INCH,
    y: y * INCH,
    cx: w * INCH,
    cy: h * INCH,
  })
  addPicture(opened, slide, {
    bytes: Buffer.from(PIXEL, 'base64'),
    ext: 'png',
    offset: at(1, 4, 2, 2),
  })
  addElement(slide, { kind: 'rect', offset: at(1, 1, 2, 2) })
  addTable(opened, 0, { rows: 2, cols: 2, offset: at(4, 1, 3, 2) })
  addChart(opened, 0, {
    kind: 'bar',
    categories: ['a', 'b'],
    series: [{ name: 's', values: [1, 2] }],
    offset: at(8, 1, 4, 3),
  })
  addModel3d(opened, 0, {
    // a .glb with nothing in it: the tab is there for any model
    bytes: Buffer.from('Z2xURgIAAAAYAAAABAAAAEpTT057fSAg', 'base64'),
    ext: 'glb',
    offset: at(8, 5, 2, 2),
  })
  const file = join(await mkdtemp(join(tmpdir(), 'genoffice-commands-')), 'commands.pptx')
  await writeFile(file, await savePptx(opened))
  return file
}

/** Those of the commands whose button is not on the tab that is up, or not in the menu it is said to be in */
const missing = (page: Page, commands: Array<{ id: string; menu: string[]; names: string[] }>) =>
  page.evaluate(async (list) => {
    const said = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim().replace(/…$/, '')
    const find = (root: ParentNode, names: string[]) => {
      const wanted = names.map(said)
      return [...root.querySelectorAll<HTMLElement>('button:not([data-rb-fold]), input')].find(
        (el) =>
          [
            el.textContent,
            el.getAttribute('aria-label'),
            el.getAttribute('data-tip'),
            ...[...el.querySelectorAll('span')].map((s) => s.textContent),
          ].some((text) => wanted.includes(said(text))),
      )
    }
    const press = (el: HTMLElement) => {
      for (const type of ['mousedown', 'mouseup', 'click'])
        el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, detail: 1 }))
      return new Promise((done) => setTimeout(done, 20))
    }
    const body = document.querySelector('.ribbon-body')!
    const close = () => press(document.querySelector<HTMLElement>('.ribbon-tabs-spacer')!)
    /** Looks on the tab, and then in the groups that are folded in a window this wide */
    const look = async (seen: () => Promise<boolean>) => {
      if (await seen()) return true
      const count = body.querySelectorAll('[data-rb-fold]').length
      for (let i = 0; i < count; i++) {
        await press(body.querySelectorAll<HTMLElement>('[data-rb-fold]')[i]!)
        const found = await seen()
        await close()
        if (found) return true
      }
      return false
    }
    const gone = new Set(list.map((c) => c.id))
    const drop = (commands: typeof list) => commands.forEach((c) => gone.delete(c.id))
    const plain = list.filter((c) => !c.menu.length)
    await look(async () => {
      drop(plain.filter((c) => find(body, c.names)))
      return plain.every((c) => !gone.has(c.id))
    })
    for (const menu of new Set(list.flatMap((c) => c.menu))) {
      const inside = list.filter((c) => c.menu.includes(menu))
      await look(async () => {
        const button = find(body, [menu]) as HTMLButtonElement | undefined
        // what has nothing to act on does not open
        if (!button || button.disabled) {
          if (button) drop(inside)
          return !!button
        }
        await press(button.querySelector<HTMLElement>('.rb-caret-hit') ?? button)
        const open = button.closest('.rb-drop-wrap')?.querySelector('.rb-drop, .rb-color-pop')
        if (open) drop(inside.filter((c) => find(open, c.names)))
        await close()
        return true
      })
    }
    return [...gone]
  }, commands)

test('slides: the search of the ribbon finds a command and presses its button', async () => {
  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'slides-command-search',
    openFile: await deck(),
  })
  try {
    const page = await waitForPageWithUrl(launched.app, '://slides/')
    await page.waitForSelector('.stage-wrap canvas', { timeout: 30_000 })
    const slide = (await page.locator('.stage-rel').boundingBox())!
    const inch = slide.width / (12192000 / INCH)
    const click = (x: number, y: number) => page.mouse.click(slide.x + x * inch, slide.y + y * inch)
    const lang = 'en'
    const tab = (id: RibbonTab) =>
      page.locator('.ribbon-tabs > .ribbon-tab', {
        hasText: new RegExp(`^${nameIn(lang, TAB_LABEL[id])}$`),
      })
    const drop = page.locator('.cmd-search-drop')
    const search = async (text: string) => {
      await page.locator('.cmd-search-open').click()
      await drop.locator('input').fill(text)
    }

    // a command in a menu of a tab that is not up
    await search('slide size custom')
    await expect(drop.locator('.cmd-search-row').first()).toContainText('Custom Size')
    await page.keyboard.press('Enter')
    const dialog = page.locator('.modal-backdrop')
    await expect(dialog).toBeVisible()
    // it can be seen a moment before it listens to the keys
    await expect(async () => {
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0, { timeout: 500 })
    }).toPass()

    // one of an object that is not selected says so, and is not done
    await search('header row')
    await expect(drop.locator('.cmd-search-row').first()).toHaveAttribute('aria-disabled', 'true')
    await page.keyboard.press('Escape')
    await expect(drop).toHaveCount(0)

    // Esc closes the search alone: the table stays selected
    await click(5, 1.02)
    await expect(tab('tableDesign')).toBeVisible()
    await search('header row')
    await expect(drop.locator('.cmd-search-row').first()).toHaveAttribute('aria-disabled', 'false')
    await page.keyboard.press('Escape')
    await expect(drop).toHaveCount(0)
    await expect(tab('tableDesign')).toBeVisible()

    // the text being typed keeps its caret: Bold is for the word picked in it
    await page.mouse.dblclick(slide.x + 2 * inch, slide.y + 2 * inch)
    const editor = page.locator('.slide-text-editor')
    await expect(editor).toBeVisible()
    await page.keyboard.type('one two')
    await page.keyboard.press(
      process.platform === 'darwin' ? 'Alt+Shift+ArrowLeft' : 'Control+Shift+ArrowLeft',
    )
    await search('bold')
    await page.keyboard.press('Enter')
    await expect
      .poll(() =>
        editor.evaluate((el) =>
          [...el.querySelectorAll('span, b')]
            .filter((s) => !s.children.length && Number(getComputedStyle(s).fontWeight) >= 600)
            .map((s) => s.textContent?.trim()),
        ),
      )
      .toEqual(['two'])
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')

    // every name of the catalog is on a button of its tab
    const gone: string[] = []
    const check = async (id: RibbonTab) => {
      await tab(id).click()
      const commands = COMMANDS.filter((c: Command) => c.tab === id).map((c) => ({
        id: c.id,
        menu: c.menus.map((m) => nameIn(lang, m)),
        names:
          typeof c.name === 'string' && c.says
            ? c.says.map((k) => nameIn(lang, k))
            : [nameIn(lang, c.name)],
      }))
      gone.push(...(await missing(page, commands)))
    }
    const always: RibbonTab[] = [
      'home',
      'insert',
      'draw',
      'design',
      'transitions',
      'animations',
      'slideShow',
      'review',
      'view',
    ]
    for (const id of always) await check(id)
    await tab('home').click()
    for (const [[x, y], tabs] of OBJECTS) {
      await click(x, y)
      for (const id of tabs) await check(id)
    }
    expect(gone).toEqual([])
  } finally {
    await closeAndSaveVideo(launched, 'slides-command-search')
  }
})
