/**
 * What the walks through a project's linked documents (project-bundle*.spec.ts) share: one
 * small document of every format the app can align, made by the built command line, and how a
 * document is opened, edited, saved and read back.
 */
import { execFile } from 'node:child_process'
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { expect, type ElectronApplication, type Frame, type Page } from '@playwright/test'
import type { ProjectBundleApi, SharedInput } from '@genoffice/project-store/bundle-api'
import JSZip from 'jszip'

const CLI = resolve(__dirname, '../packages/cli/dist/genoffice.cjs')

/** Runs the built command line; its settings stay in `dir` */
async function cli(dir: string, ...args: string[]): Promise<string> {
  const { stdout } = await promisify(execFile)(process.execPath, [CLI, ...args], {
    env: { ...process.env, GENOFFICE_HOME: join(dir, '.cli'), GENOFFICE_AUDIT_LOG: 'off' },
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
  })
  return stdout
}

export const PLAN = '운영 계획서.hwpx'
export const REPORT = '진행 보고.hwp'
export const NOTICE = '참가 안내문.docx'
export const BUDGET = '예산안.xlsx'
export const DECK = '발표 자료.pptx'
export const POST = '홍보 글.md'
export const PAGE = '안내.html'
export const MAP = '생각 정리.xmind'
export const LAST_YEAR = '작년 결과.docx'

/** Every document that is kept in line; `LAST_YEAR` is reference material */
export const MADE = [PLAN, REPORT, NOTICE, BUDGET, DECK, POST, PAGE, MAP] as const
export type Made = (typeof MADE)[number]

const TEXTS = {
  [PLAN]: `# 봄 워크숍 운영 계획서

| 구분 | 내용 |
| --- | --- |
| 일시 | 2027. 3. 13.(토) 14:00 |
| 장소 | 시민회관 2층 대강당 |
| 예산 | 1,250,000원 |

작년 행사는 2026년 3월 13일이었다.
`,
  [REPORT]: `# 준비 진행 보고

행사는 3월 13일(토) 오후 2시에 연다.

총예산은 1,250,000원이다. 접수는 온라인으로 받는다.
`,
  [NOTICE]: `# 봄 워크숍 참가 안내

- 일시: 2027년 3월 13일(토) 오후 2시
- 장소: 시민회관 2층 대강당

문의는 전화로 받습니다.
`,
  [LAST_YEAR]: `# 작년 결과 보고

올해는 2027년 3월 13일에 열기로 하였다.
`,
}

const POST_TEXT = `# 봄 워크숍에 놀러 오세요

3월 13일 토요일, 시민회관 2층 대강당에서 만나요!
`

const PAGE_TEXT = `<!doctype html>
<html lang="ko">
  <head><meta charset="utf-8" /><title>안내</title></head>
  <body>
    <h1>봄 워크숍</h1>
    <p>일시: 2027년 3월 13일(토) 오후 2시</p>
  </body>
</html>
`

const box = (y: number, text: string) => ({
  op: 'addElement',
  target: { slide: 0 },
  kind: 'textbox',
  offset: { x: 720000, y, cx: 10080000, cy: 1080000 },
  paragraphs: [{ runs: [{ text, fontSize: 24 }] }],
})

/** Makes the documents in `dir`; copy the folder for each test */
export async function makeDocuments(dir: string, work: string): Promise<void> {
  await mkdir(dir, { recursive: true })
  await mkdir(work, { recursive: true })
  for (const [name, text] of Object.entries(TEXTS)) {
    const source = join(work, `${name}.md`)
    await writeFile(source, text)
    const to = name.slice(name.lastIndexOf('.') + 1)
    await cli(work, 'convert', source, '--to', to, '--out', join(dir, name), '--force')
  }
  const rows = [
    ['항목', '금액', '비고'],
    ['대관료', 1000000, '3월 13일 시민회관'],
    ['식비', 250000, ''],
    ['합계', '=SUM(B2:B3)', ''],
  ]
  await writeFile(join(work, 'rows.json'), JSON.stringify({ sheets: [{ name: '집계', rows }] }))
  const deck = [box(720000, '2027 봄 워크숍'), box(2160000, '3. 13.(토) 14:00, 시민회관')]
  await writeFile(join(work, 'deck.json'), JSON.stringify(deck))
  await writeFile(join(work, 'map.txt'), '- 봄 워크숍\n  - 3월 13일(토) 대관\n  - 홍보\n')
  const make = (...args: string[]) => cli(work, ...args, '--force')
  await make(
    'create',
    '--type',
    'xlsx',
    '--from',
    join(work, 'rows.json'),
    '--out',
    join(dir, BUDGET),
  )
  await make('create', '--type', 'pptx', '--ops', join(work, 'deck.json'), '--out', join(dir, DECK))
  await make('map', 'create', '--outline', join(work, 'map.txt'), '--out', join(dir, MAP))
  await writeFile(join(dir, POST), POST_TEXT)
  await writeFile(join(dir, PAGE), PAGE_TEXT)
}

/** The text of a document as the file on disk holds it */
export async function textOf(path: string, work: string): Promise<string> {
  if (path.endsWith('.hwp')) return cli(work, 'hwp', 'read', path)
  const bytes = await readFile(path)
  if (/\.(md|html|txt)$/.test(path)) return bytes.toString('utf8')
  const zip = await JSZip.loadAsync(bytes)
  const parts = Object.values(zip.files).filter(({ name }) => /\.(xml|json)$/.test(name))
  const texts = await Promise.all(parts.map((part) => part.async('string')))
  // a date may be split over runs: its letters follow each other once the tags are gone
  return texts.map((text) => text.replace(/<[^>]*>/g, '')).join('\n')
}

export async function slidesIn(path: string): Promise<number> {
  const zip = await JSZip.loadAsync(await readFile(path))
  return Object.keys(zip.files).filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name)).length
}

// ────────────────────────── the project's tab ──────────────────────────

type Api = Omit<ProjectBundleApi, 'onChanged' | 'onShowView' | 'propose'>

/** One request of the project's own tab, as its screen makes it */
export async function ask<K extends keyof Api>(
  tab: Page,
  method: K,
  args: Omit<Parameters<Api[K]>[0] & object, 'projectId'>,
): Promise<Awaited<ReturnType<Api[K]>>> {
  return tab.evaluate(
    async ([name, own]) => {
      const api = (window as unknown as { projectBundleApi: Record<string, unknown> })
        .projectBundleApi
      const projectId = new URLSearchParams(location.search).get('project')
      return (api[name] as (args: object) => Promise<never>)({ projectId, ...own })
    },
    [method, args] as const,
  )
}

/** The documents of the project are read and counted */
export async function counted(tab: Page) {
  let last: Awaited<ReturnType<Api['open']>> | undefined
  await expect
    .poll(
      async () => {
        last = await ask(tab, 'open', {})
        return last.status === 'ok' && !last.counting
      },
      { timeout: 60_000 },
    )
    .toBe(true)
  if (last?.status !== 'ok') throw new Error('the project is gone')
  return last
}

export async function share(tab: Page, shared: SharedInput): Promise<string> {
  const saved = await ask(tab, 'saveShared', { shared })
  if (saved.status !== 'ok') throw new Error(`not saved: ${JSON.stringify(saved)}`)
  return saved.id
}

/** Every sure place is brought in line; answers by the document's path */
export async function alignAll(tab: Page, only: { shared?: string[]; path?: string } = {}) {
  const preview = await ask(tab, 'preview', only)
  if (preview.status !== 'ok') throw new Error('no preview')
  const placeIds = preview.documents.flatMap(({ places }) =>
    places.filter(({ tier }) => tier === 'sure').map(({ id }) => id),
  )
  const result = await ask(tab, 'apply', { previewId: preview.previewId, placeIds })
  if (result.status !== 'ok') throw new Error(`not aligned: ${result.status}`)
  return new Map(result.documents.map((document) => [document.path, document]))
}

// ────────────────────────── the editors ──────────────────────────

const EDITORS: Record<Made, string> = {
  [PLAN]: 'hwp',
  [REPORT]: 'hwp',
  [NOTICE]: 'docs',
  [BUDGET]: 'sheets',
  [DECK]: 'slides',
  [POST]: 'markdown',
  [PAGE]: 'html',
  [MAP]: 'mindmap',
}

/** Something of the document is on screen and takes edits */
const READY: Record<string, string> = {
  hwp: '.hwp-app[data-phase="ready"]',
  docs: '.doc-page, .page, .ProseMirror',
  sheets: '[data-u-comp="defined-name"] input',
  slides: '.thumb',
  markdown: '.doc-editor',
  html: '.preview-frame',
  mindmap: 'me-tpc',
}

export interface OpenTab {
  id: string
  title: string
  filePath?: string
}

export const tabsOf = (shell: Page): Promise<OpenTab[]> =>
  shell.evaluate(() =>
    (window as unknown as { aiOfficeTabs: { list(): Promise<OpenTab[]> } }).aiOfficeTabs.list(),
  )

export const isFile = ({ filePath }: OpenTab, name: string) =>
  filePath?.replace(/\\/g, '/').endsWith(`/${name}`) ?? false

/** The pages of an editor, those of tabs that were closed left out */
export async function pagesOf(app: ElectronApplication, name: Made): Promise<Page[]> {
  const pages: Page[] = []
  for (const page of app.windows()) {
    if (page.isClosed()) continue
    const href = await page.evaluate(() => location.href).catch(() => '')
    if (href.includes(`://${EDITORS[name]}/`)) pages.push(page)
  }
  return pages
}

export async function isReady(page: Page, name: Made): Promise<void> {
  await expect(page.locator(READY[EDITORS[name]]!).first()).toBeVisible({ timeout: 90_000 })
}

/** Opens a document from home, as a click on its name does, and waits for its editor */
export async function openDocument(
  app: ElectronApplication,
  shell: Page,
  dir: string,
  name: Made,
): Promise<Page> {
  const before = new Set(await pagesOf(app, name))
  await shell.evaluate(
    (path) =>
      (
        window as unknown as { aiOffice: { openPath(path: string): Promise<void> } }
      ).aiOffice.openPath(path),
    join(dir, name),
  )
  return newPage(app, name, before)
}

/** The page an editor has that it did not have before */
export async function newPage(
  app: ElectronApplication,
  name: Made,
  before: ReadonlySet<Page>,
): Promise<Page> {
  let page: Page | undefined
  await expect
    .poll(async () => (page = (await pagesOf(app, name)).find((each) => !before.has(each))), {
      message: `the editor of ${name}`,
      timeout: 60_000,
    })
    .toBeTruthy()
  await isReady(page!, name)
  return page!
}

async function studio(page: Page): Promise<Frame> {
  await expect
    .poll(() => page.frames().some((frame) => frame.url().includes('/studio/')))
    .toBe(true)
  return page.frames().find((frame) => frame.url().includes('/studio/'))!
}

const inStudio = async (page: Page, method: string, args: unknown[]): Promise<unknown> =>
  (await studio(page)).evaluate(
    async ([name, own]) => {
      const { plugins } = (
        window as unknown as {
          rhwpStudio: {
            plugins: {
              load(id: string): Promise<unknown>
              invoke(id: string, method: string, args: unknown[]): unknown
            }
          }
        }
      ).rhwpStudio
      await plugins.load('ieum-agent')
      return plugins.invoke('ieum-agent', name, own)
    },
    [method, args] as const,
  )

/** A person's change to a document that is open: `EDITED` stands in its file once it is saved */
export const EDITED = 'Added'

export async function edit(page: Page, name: Made): Promise<void> {
  const { keyboard } = page
  switch (EDITORS[name]) {
    case 'hwp': {
      const word = name === PLAN ? '구분' : '온라인'
      expect(await inStudio(page, 'replaceAllText', [word, EDITED])).toMatchObject({ ok: true })
      return
    }
    case 'docs':
      await page.getByText('문의는 전화로').first().click()
      await keyboard.press('End')
      return keyboard.type(EDITED)
    case 'sheets':
      // the name box is there before the grid takes keys: until it names a cell and the window
      // is no longer locked for the opening, the first letters go nowhere or to the name box
      await expect(page.locator(`main:not([inert]) ${READY.sheets}`)).toHaveValue(/./, {
        timeout: 30_000,
      })
      await page.locator(READY.sheets!).fill('E9')
      await keyboard.press('Enter')
      await keyboard.type(EDITED, { delay: 50 })
      return keyboard.press('Enter')
    case 'slides':
      await page.locator('.thumb').first().click()
      return keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+n' : 'Control+m')
    case 'markdown':
      await page.locator('.doc-editor h1').first().click()
      await keyboard.press('End')
      return keyboard.type(EDITED)
    case 'html':
      // the preview is what opens; the source is where one writes
      if (await page.locator('.pane-source').isHidden()) {
        await page.locator('.rb-view', { hasText: '분할' }).click()
      }
      await page.locator('.source-editor .cm-content').click()
      await keyboard.press('ControlOrMeta+End')
      return keyboard.type(`<!-- ${EDITED} -->`)
    default:
      await page.locator('.mm-sheet-host:not([hidden]) me-root me-tpc').click()
      await keyboard.press('Tab')
      await page.waitForSelector('#input-box')
      await keyboard.type(EDITED)
      return keyboard.press('Enter')
  }
}

/** The editor's own "Save" */
export async function save(app: ElectronApplication, page: Page, name: Made): Promise<void> {
  if (EDITORS[name] === 'hwp') {
    await (
      await studio(page)
    ).evaluate(() => window.dispatchEvent(new CustomEvent('ieum:file-command', { detail: 'save' })))
    return
  }
  if (EDITORS[name] === 'sheets') {
    const href = await page.evaluate(() => location.href)
    await app.evaluate(({ webContents }, url) => {
      for (const contents of webContents.getAllWebContents())
        if (contents.getURL() === url) contents.send('menu:action', 'save')
    }, href)
    return
  }
  if (EDITORS[name] === 'slides') {
    const saved = await page.evaluate(() =>
      (window as unknown as { slidesApi: { save(): Promise<{ ok: boolean }> } }).slidesApi.save(),
    )
    expect(saved).toMatchObject({ ok: true })
    return
  }
  await page.keyboard.press('ControlOrMeta+s')
}

export const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  )

/** How many pixels of the page have the colour of the marks: two editors draw on a canvas */
export async function markedPixels(page: Page): Promise<number> {
  const picture = (await page.screenshot({ type: 'png' })).toString('base64')
  return page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0))
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const canvas = new OffscreenCanvas(image.width, image.height)
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const { data: pixels } = context.getImageData(0, 0, image.width, image.height)
    let count = 0
    for (let at = 0; at < pixels.length; at += 4) {
      const [red, green, blue] = [pixels[at]!, pixels[at + 1]!, pixels[at + 2]!]
      if (red > 240 && green > 220 && green < 250 && blue > 150 && blue < 220) count++
    }
    return count
  }, picture)
}

interface TabsApi {
  tearOff(id: string, screenX: number, screenY: number): Promise<boolean>
  dragTornWindow(screenX: number, screenY: number): void
  endTornDrag(): Promise<void>
}

/** Drags a tab onto the right edge of the window: beside the document in front, or beside itself */
export async function splitWith(app: ElectronApplication, shell: Page, id: string): Promise<void> {
  const { x, y, width, height } = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]!.getContentBounds(),
  )
  const call = (name: keyof TabsApi, ...args: unknown[]) =>
    shell.evaluate(
      ([method, own]) =>
        (
          window as unknown as {
            aiOfficeTabs: Record<string, (...args: unknown[]) => Promise<unknown>>
          }
        ).aiOfficeTabs[method]!(...own),
      [name, args] as const,
    )
  expect(await call('tearOff', id, 500, 400)).toBe(true)
  const middle = Math.round(y + height / 2)
  await expect(async () => {
    // a hint that was missed is only sent again after the tab left the edge
    await call('dragTornWindow', Math.round(x + width / 2), middle)
    await call('dragTornWindow', x + width - 8, middle)
    await expect(shell.locator('.tab-split-hint')).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 15_000 })
  await call('endTornDrag')
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** Where the window has the documents in sight, by the title of their tab's page */
export const viewsOf = (app: ElectronApplication): Promise<{ url: string; bounds: Rect }[]> =>
  app.evaluate(({ BrowserWindow, WebContentsView }) => {
    const views = BrowserWindow.getAllWindows()[0]!.contentView.children
    return views.flatMap((view) =>
      view instanceof WebContentsView && view.getVisible() && view.getBounds().width > 0
        ? [{ url: view.webContents.getURL(), bounds: view.getBounds() }]
        : [],
    )
  })

/**
 * A picture of the whole window: its own page, and over it the documents where they stand.
 * No screenshot has both, for each of them is a page of its own.
 */
export async function windowPicture(app: ElectronApplication, shell: Page): Promise<Buffer> {
  const pictures = await app.evaluate(async ({ BrowserWindow, WebContentsView }) => {
    const views = BrowserWindow.getAllWindows()[0]!.contentView.children
    const out: { data: string; x: number; y: number; width: number; height: number }[] = []
    for (const view of views) {
      if (!(view instanceof WebContentsView) || !view.getVisible()) continue
      const image = await view.webContents.capturePage()
      out.push({ data: image.toPNG().toString('base64'), ...view.getBounds() })
    }
    return out
  })
  const own = (await shell.screenshot({ type: 'png' })).toString('base64')
  const whole = await shell.evaluate(
    async ([page, views]) => {
      const load = (data: string) => {
        const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0))
        return createImageBitmap(new Blob([bytes], { type: 'image/png' }))
      }
      const base = await load(page)
      const canvas = new OffscreenCanvas(base.width, base.height)
      const context = canvas.getContext('2d')!
      context.drawImage(base, 0, 0)
      const ratio = base.width / innerWidth
      for (const { data, x, y, width, height } of views) {
        if (!data || width === 0) continue
        context.drawImage(await load(data), x * ratio, y * ratio, width * ratio, height * ratio)
      }
      const bytes = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())
      let text = ''
      for (const byte of bytes) text += String.fromCharCode(byte)
      return btoa(text)
    },
    [own, pictures] as const,
  )
  return Buffer.from(whole, 'base64')
}
