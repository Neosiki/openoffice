/**
 * After Add to Dictionary the Word editor types one trusted space and takes it
 * out again so Blink marks the misspellings anew (editor/respell-kick.ts). That
 * space must leave no trace whatever happens meanwhile: every case does the
 * same things with and without the kick and has to end up the same. The real
 * editor runs in a headless page, so no app window opens and no dictionary is
 * written; the squiggles themselves are in docs-spell-suggestions.spec.ts.
 */
import { test, expect, chromium } from '@playwright/test'
import type { Browser, CDPSession, Page } from '@playwright/test'
import { build } from 'esbuild'
import { join } from 'node:path'

const EDITOR_DIR = join(__dirname, '../apps/docs/src/renderer/editor')
const ENTRY = `
  import { Editor } from '@tiptap/core'
  import { undoDepth } from '@tiptap/pm/history'
  import { editorExtensions } from './extensions'
  import { getActiveSubEditor, setActiveSubEditor } from './active-editor'
  import { runRespellKick } from './respell-kick'
  const p = (...content) => ({ type: 'docParagraph', content })
  const t = (text, mark) => ({ type: 'text', text, marks: mark ? [mark] : [] })
  const make = (id, ...content) =>
    new Editor({
      element: document.getElementById(id),
      extensions: editorExtensions,
      content: { type: 'doc', content },
    })
  const editor = make(
    'body',
    p(t('The fox jumsp over the qzvx lazyy dog')),
    p(t('Second  line of text')),
    p(),
    p(t('go to '), t('a linnk', { type: 'link', attrs: { href: 'https://example.com' } })),
  )
  const box = make('box', p(t('box text')))
  let edits = 0
  editor.on('transaction', ({ transaction }) => void (edits += transaction.docChanged ? 1 : 0))
  editor.on('focus', () => setActiveSubEditor(null))
  // a live range collapses when its text node is rewritten as a whole, which is
  // also what wipes Blink's spell markers
  const words = ['jumsp', 'lazyy'].map((word) => {
    const node = editor.view.dom.querySelector('p').firstChild
    const range = document.createRange()
    range.setStart(node, node.data.indexOf(word))
    range.setEnd(node, node.data.indexOf(word) + word.length)
    return range
  })
  // The app always has listeners above the editor (React's, on the root), and each
  // one lets pending mutation records out before the editor's own listener runs
  for (const type of ['keydown', 'keypress', 'beforeinput', 'input', 'selectionchange'])
    window.addEventListener(type, () => {}, true)
  // a range selected again while the space is in cancels the check Blink has pending
  let reselected = 0
  document.addEventListener('selectionchange', () => {
    const line = editor.view.dom.querySelector('p').textContent
    if (!getSelection().isCollapsed && line !== editor.state.doc.firstChild.textContent) reselected++
  })
  const text = (e) => e.state.doc.textBetween(0, e.state.doc.content.size, '|')
  Object.assign(window, {
    editor,
    select(from, to) {
      editor.view.focus()
      editor.commands.setTextSelection({ from, to })
    },
    useBox() {
      box.view.focus()
      box.commands.setTextSelection(4)
      setActiveSubEditor(box)
    },
    reselected: () => reselected,
    kick: () => runRespellKick(editor.view, { send: () => window.send() }),
    outcome: () => ({
      doc: text(editor),
      screen: [...editor.view.dom.querySelectorAll('p')].map((e) => e.textContent).join('|'),
      emptyLine: editor.view.dom.querySelectorAll('p')[2]?.innerHTML,
      caret: getActiveSubEditor() === box ? null : editor.state.selection.toJSON(),
      edits,
      undo: undoDepth(editor.state),
      words: words.map(String),
      box: text(box),
      boxCaret: box.state.selection.from,
      focus: document.activeElement.closest('[id]')?.id,
      other: document.getElementById('other').value,
    }),
  })`

type Act = (page: Page, cdp: CDPSession) => Promise<unknown>
interface Case {
  /** selection in the first paragraphs; the word a right-click selected by default */
  at?: [number, number]
  /** between the kick's start and its space */
  before?: Act
  /** while the space is in the document */
  after?: Act
  /** the kick gave up waiting before its space came */
  late?: boolean
  /** the space comes before ProseMirror has settled the selection */
  early?: boolean
  /** the kick starts with the focus on the button that asked for it, as Review > Spelling does */
  button?: boolean
  box?: boolean
}

const clickSecondLine: Act = async (page) => {
  const line = (await page.locator('#body p').nth(1).boundingBox())!
  await page.mouse.click(line.x + 60, line.y + line.height / 2)
}
const insertByProgram: Act = (page) =>
  page.evaluate(() => {
    const { editor } = window as unknown as { editor: import('@tiptap/core').Editor }
    editor.view.dispatch(editor.state.tr.insertText('AI ', 5))
  })
const composeHangul: Act = async (_page, cdp) => {
  for (const text of ['ㅎ', '하', '한'])
    await cdp.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 })
  await cdp.send('Input.insertText', { text: '한' })
}
const type =
  (text: string): Act =>
  (page) =>
    page.keyboard.type(text)
const focusElsewhere: Act = (page) => page.locator('#other').focus()
const END: [number, number] = [38, 38]

const CASES: Record<string, Case> = {
  'nothing else happens': {},
  'the caret is at the end of a paragraph': { at: END },
  'Spelling is turned on again from its button': { at: END, button: true, early: true },
  'the space comes at once': { early: true },
  'the caret is in an empty paragraph': { at: [62, 62] },
  'the caret is at the end of a link': { at: [77, 77] },
  'the user clicks before the space comes': { before: clickSecondLine },
  'the user clicks while the space is in': { after: clickSecondLine },
  'the user types before the space comes': { at: END, before: type('k') },
  'the user types while the space is in': { at: END, after: type(' k') },
  'Hangul is composed before the space comes': { at: END, before: composeHangul },
  'Hangul is composed while the space is in': { at: END, after: composeHangul },
  'the text changes before the space comes': { before: insertByProgram },
  'the text changes while the space is in': { after: insertByProgram },
  'the focus moves before the space comes': { before: focusElsewhere },
  'the focus moves while the space is in': { after: focusElsewhere },
  'the space comes after the wait for it': { late: true },
  'a textbox is being edited': { box: true },
  'the user types on in a textbox': { box: true, after: type('a b') },
}

let browser: Browser
let bundle: string
test.beforeAll(async () => {
  const built = await build({
    stdin: { contents: ENTRY, resolveDir: EDITOR_DIR, loader: 'js' },
    bundle: true,
    write: false,
    format: 'iife',
    loader: { '.css': 'empty' },
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'error',
  })
  bundle = built.outputFiles[0]!.text
  browser = await chromium.launch()
})
test.afterAll(() => browser?.close())

async function play(steps: Case, kick: boolean) {
  const { at = [24, 28], before, after, late, early, button, box } = steps
  const page = await browser.newPage()
  try {
    const cdp = await page.context().newCDPSession(page)
    // as the main process does it: a raw keydown and a char, stamped when they were sent
    const space = async (timestamp: number) => {
      const key = { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, timestamp }
      await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key })
      await cdp.send('Input.dispatchKeyEvent', { type: 'char', text: ' ', ...key })
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key })
    }
    await page.setContent(
      '<style>.ProseMirror { white-space: pre-wrap; min-height: 200px }</style>' +
        '<div id="body"></div><div id="box"></div><input id="other"><button id="menu">Menu</button>',
    )
    await page.addScriptTag({ content: bundle })
    await page.evaluate(([from, to]) => {
      const w = window as unknown as { select(from: number, to: number): void }
      w.select(from!, to!)
    }, at)
    await page.locator('#menu').click()
    await page.evaluate(
      ([button, box]) => {
        // a menu goes away with the focus its item took
        if (!button) document.getElementById('menu')!.remove()
        if (box) (window as unknown as { useBox(): void }).useBox()
      },
      [button ?? false, box ?? false],
    )
    if (kick) {
      let sentAt = 0
      await page.exposeFunction('send', async () => {
        // ProseMirror settles the selection 20ms after it gets the focus
        if (!early) await page.waitForTimeout(50)
        sentAt = Date.now() / 1000
        await before?.(page, cdp)
        if (late) return
        await space(Date.now() / 1000)
        await after?.(page, cdp)
      })
      await page.evaluate(() => (window as unknown as { kick(): Promise<boolean> }).kick())
      if (late) await space(sentAt)
    } else {
      await page.evaluate((box) => {
        const w = window as unknown as { editor: { view: { focus(): void } } }
        if (!box) w.editor.view.focus()
      }, box)
      await page.waitForTimeout(50)
      await before?.(page, cdp)
      await after?.(page, cdp)
    }
    await page.waitForTimeout(50)
    const outcome = () =>
      page.evaluate(() => (window as unknown as { outcome(): object }).outcome())
    const first = await outcome()
    // a space left on the screen gets into the document with the next key
    await page.keyboard.press('X')
    await page.waitForTimeout(50)
    const reselected = await page.evaluate(() =>
      (window as unknown as { reselected(): number }).reselected(),
    )
    return { first, next: await outcome(), reselected }
  } finally {
    await page.close()
  }
}

for (const [name, steps] of Object.entries(CASES)) {
  test(`the respell space leaves no trace when ${name}`, async () => {
    expect(await play(steps, true)).toEqual(await play(steps, false))
  })
}
