import { test, expect } from '@playwright/test'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  addElement,
  addSlideComment,
  createBlankPptx,
  insertBlankSlide,
  openPptx,
  savePptx,
  setSlideNotes,
  type OpenedPptx,
  type TextElement,
} from '@genoffice/pptx-engine'
import { launchShell, closeAndSaveVideo, waitForPageWithUrl } from './helpers'

const INCH = 914400
const words = (text: string) => [{ runs: [{ text }] }]
const box = (x: number, y: number) => ({ x: x * INCH, y: y * INCH, cx: 3 * INCH, cy: INCH })

/** The deck, and a copy that came back with a word, a place, a note, a comment and a slide changed */
async function decks(): Promise<{ mine: string; theirs: string }> {
  const dir = await mkdtemp(join(tmpdir(), 'genoffice-compare-'))
  const opened = await openPptx(await createBlankPptx())
  insertBlankSlide(opened, 0)
  insertBlankSlide(opened, 1)
  opened.deck.slides.forEach((slide, i) => {
    slide.elements = []
    const text = ['Plans for spring', 'What it costs', 'Who does what'][i]!
    addElement(slide, { kind: 'textbox', offset: box(1, 1), paragraphs: words(text) })
    addElement(slide, { kind: 'rect', offset: box(1, 3), paragraphs: words(`Box ${i}`) })
  })
  const mine = join(dir, 'mine.pptx')
  await writeFile(mine, await savePptx(opened))

  const changed = await openPptx(await readFile(mine))
  const [title, shape] = changed.deck.slides[0]!.elements as TextElement[]
  title!.text!.paragraphs = words('Plans for summer')
  title!.dirty = true
  shape!.transform.offset.x = 6 * INCH
  shape!.dirtyTransform = true
  setSlideNotes(changed, 1, 'Ask for the bill')
  addSlideComment(changed, 1, { author: 'Kim', text: 'Is this right?' })
  insertBlankSlide(changed, 2)
  addElement(changed.deck.slides[3]!, {
    kind: 'textbox',
    offset: box(2, 2),
    paragraphs: words('Thank you'),
  })
  const theirs = join(dir, 'theirs.pptx')
  await writeFile(theirs, await savePptx(changed))
  return { mine, theirs }
}
const texts = (opened: OpenedPptx) =>
  opened.deck.slides.map((s) =>
    s.elements
      .map((e) => (e as TextElement).text?.paragraphs.flatMap((p) => p.runs.map((r) => r.text)))
      .join('|'),
  )

test('slides: Compare lists what another copy has differently and takes over what is picked', async () => {
  const { mine, theirs } = await decks()
  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'slides-compare',
    openFile: mine,
  })
  try {
    await launched.app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = (async () => ({
        canceled: false,
        filePaths: [file],
      })) as typeof dialog.showOpenDialog
    }, theirs)
    const page = await waitForPageWithUrl(launched.app, '://slides/')
    await page.waitForSelector('.stage-wrap canvas', { timeout: 30_000 })
    await page
      .getByText(/^(?:Review|검토)$/)
      .first()
      .click()
    await page.getByRole('button', { name: /^(?:Compare|비교)$/ }).click()

    const pane = page.locator('.compare-pane')
    const rows = pane.locator('.compare-slides button')
    await expect(rows).toHaveCount(3)
    const changes = pane.locator('.compare-change')
    await expect(changes).toHaveCount(2)
    await expect(changes.nth(0).locator('del')).toHaveText('spring')
    await expect(changes.nth(0).locator('ins')).toHaveText('summer')
    await expect(pane.locator('.compare-mark')).toHaveCount(2)

    // one of the two: the other one stays as it is
    await changes.nth(0).locator('.compare-take').click()
    await expect(changes).toHaveCount(1)
    await expect(pane.locator('.compare-words')).toHaveCount(0)

    // and back again: the list follows an undo
    await page.locator('.qa-btn').nth(1).click()
    await expect(changes).toHaveCount(2)
    await changes.nth(0).locator('.compare-take').click()
    await expect(changes).toHaveCount(1)

    await rows.nth(1).click()
    await expect(changes).toHaveCount(2)
    await expect(changes.nth(0)).toContainText('Ask for the bill')
    await expect(changes.nth(1)).toContainText('Is this right?')
    await pane.locator('.compare-foot button').first().click()
    await expect(rows).toHaveCount(2)

    // the slide only the other one has is seen in the pane, and comes where it stands there
    await rows.last().click()
    await expect(pane.locator('.compare-theirs canvas')).toHaveCount(1)
    await pane.locator('.compare-take').click()
    await expect(rows).toHaveCount(1)
    await expect(page.locator('.thumb')).toHaveCount(4)

    await pane.locator('.compare-foot button').last().click()
    await expect(pane.locator('.comments-empty')).toBeVisible()
    await page.locator('.qa-btn').first().click()
    const wanted = await openPptx(await readFile(theirs))
    await expect
      .poll(async () => texts(await openPptx(await readFile(mine))))
      .toEqual(texts(wanted))

    // an earlier version of the deck is the other one too
    await page.getByRole('button', { name: /^(?:Version history|버전 기록)$/ }).click()
    const versions = page.locator('.vt-btn', { hasText: /^(?:Compare|비교)$/ })
    await expect(versions.first()).toBeVisible()
    await versions.first().click()
    await expect(page.locator('.vt-btn')).toHaveCount(0)
    await expect(pane.locator('.compare-file-name')).not.toContainText('theirs.pptx')
    await expect(pane.locator('.comments-empty')).toBeVisible()
    await page.getByRole('button', { name: /^(?:End comparison|비교 끝내기)$/ }).click()
    await expect(pane).toHaveCount(0)
  } finally {
    await closeAndSaveVideo(launched, 'slides-compare')
  }
})
