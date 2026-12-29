import { test, expect } from '@playwright/test'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  addElement,
  addSlideComment,
  createBlankPptx,
  openPptx,
  savePptx,
} from '@genoffice/pptx-engine'
import { launchShell, closeAndSaveVideo, waitForPageWithUrl } from './helpers'

const INCH = 914400

async function deck(): Promise<string> {
  const opened = await openPptx(await createBlankPptx())
  addElement(opened.deck.slides[0]!, {
    kind: 'ellipse',
    offset: { x: INCH, y: INCH, cx: 2 * INCH, cy: 2 * INCH },
  })
  addSlideComment(opened, 0, { author: 'Kim', text: 'Is this needed?' })
  const file = join(await mkdtemp(join(tmpdir(), 'genoffice-review-')), 'review.pptx')
  await writeFile(file, await savePptx(opened))
  return file
}

test('slides: the Review tab finds what cannot be seen, and a comment is answered in its thread', async () => {
  const launched = await launchShell({
    onboardingSeen: true,
    videoDir: 'slides-review',
    openFile: await deck(),
  })
  try {
    const page = await waitForPageWithUrl(launched.app, '://slides/')
    await page.waitForSelector('.stage-wrap canvas', { timeout: 30_000 })
    await page
      .getByText(/^(?:Review|검토)$/)
      .first()
      .click()

    await page.getByRole('button', { name: /^(?:Check Accessibility|접근성 검사)$/ }).click()
    const rules = page.locator('.a11y-rule-head')
    await expect(rules).toHaveCount(8)
    const alt = rules.nth(1)
    await expect(alt.locator('.a11y-count')).toHaveText('1')
    await alt.click()
    await page.locator('.a11y-fix textarea').fill('A round button')
    await page.locator('.a11y-fix textarea').press('Enter')
    await expect(alt.locator('.a11y-count')).toHaveCount(0)

    // the slide has no title: one is added above it, for those who listen
    const title = rules.nth(3)
    await title.click()
    await page.locator('.a11y-check input').check()
    await page.locator('.a11y-fix input[type="text"]').fill('Buttons')
    await page.locator('.a11y-fix .btn-primary').click()
    await expect(title.locator('.a11y-count')).toHaveCount(0)

    await page.getByRole('button', { name: /^(?:Comments Pane|메모 창)/ }).click()
    const thread = page.locator('.comment-thread')
    await expect(thread).toHaveCount(1)
    await thread.locator('.comment-reply-trigger').first().click()
    await thread.locator('textarea').fill('Yes')
    await thread.locator('.comment-reply-btn.primary').click()
    await expect(thread.locator('.comment-card')).toHaveCount(2)
    await expect(thread.locator('.comment-text').last()).toHaveText('Yes')
  } finally {
    await closeAndSaveVideo(launched, 'slides-review')
  }
})
