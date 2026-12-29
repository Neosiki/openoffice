#!/usr/bin/env node
/**
 * Times opening and saving decks in the built app and reads the memory it takes (see README.md).
 * Usage: node tools/slides-parity/perf.mjs <deck.pptx> [...]
 *
 * Build first (npm run build -w @genoffice/slides && npm run build -w @genoffice/shell).
 * The deck is copied, the app runs off screen with a scratch data folder, and every deck gets a
 * fresh app so nothing is warm.
 */
/* global document, window */
import { copyFileSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { _electron as electron } from 'playwright-core'

const SHELL = resolve(import.meta.dirname, '../../apps/shell')
const LIMIT_MS = 180_000
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

async function deckPage(app, since) {
  while (Date.now() - since < LIMIT_MS) {
    for (const page of app.windows()) {
      if (!page.url().includes('://slides/')) continue
      const count = await page
        .evaluate(() => document.querySelectorAll('.thumb').length)
        .catch(() => 0)
      if (count) return { page, count }
    }
    await wait(50)
  }
  throw new Error('the deck did not open in time')
}

async function measure(file) {
  const dir = mkdtempSync(join(tmpdir(), 'slides-perf-'))
  const deck = join(dir, 'deck.pptx')
  copyFileSync(file, deck)
  writeFileSync(
    join(dir, 'app-settings.json'),
    JSON.stringify({ onboardingSeen: true, editorPickSeen: true }),
  )
  writeFileSync(
    join(dir, 'ai-settings.json'),
    JSON.stringify({
      providers: {},
      subscriptionNoticeSeen: true,
      subscriptionNoticeVersion: 2,
      pdfSendNoticeSeen: 1,
    }),
  )
  const { ELECTRON_RUN_AS_NODE: _drop, ...env } = process.env
  const started = Date.now()
  const app = await electron.launch({
    executablePath: createRequire(join(SHELL, 'package.json'))('electron'),
    args: ['--disable-features=CalculateNativeWinOcclusion', SHELL, deck],
    env: { ...env, GENOFFICE_USER_DATA: dir, GENOFFICE_NO_SPARE_VIEW: '1', GENOFFICE_E2E: '1' },
    timeout: LIMIT_MS,
  })
  const child = app.process() // gone from the handle once the app has closed
  try {
    await app.firstWindow()
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setBounds({ x: -4000, y: 40, width: 1600, height: 1000 }),
    )
    const { page, count } = await deckPage(app, started)
    const opened = Date.now() - started
    // The deck's own fonts arrive after the first paint
    while (
      Date.now() - started < LIMIT_MS &&
      (await page.evaluate(() => window.__genofficeDocFontsSynced === false))
    )
      await wait(50)
    const ready = Date.now() - started
    await wait(1500)
    const memory = await app.evaluate(({ app: a }) =>
      a.getAppMetrics().reduce((sum, m) => sum + m.memory.workingSetSize, 0),
    )
    const saved = await page.evaluate(async () => {
      const [shape] = await window.slidesApi.getShapeKeys(0)
      if (shape)
        await window.slidesApi.setElementName({
          slideIndex: 0,
          sourceId: shape.sourceId,
          name: 'perf',
        })
      const t = performance.now()
      const result = await window.slidesApi.save()
      return { ms: Math.round(performance.now() - t), ok: result?.ok === true }
    })
    return { count, opened, ready, memoryMB: Math.round(memory / 1024), saved }
  } finally {
    await Promise.race([app.close().catch(() => {}), wait(8000)])
    if (child.exitCode === null) child.kill('SIGKILL')
    await wait(300)
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
}

const files = process.argv.slice(2)
if (!files.length) {
  console.error('usage: node tools/slides-parity/perf.mjs <deck.pptx> [...]')
  process.exit(1)
}
for (const file of files) {
  const mb = (statSync(file).size / 1024 / 1024).toFixed(1)
  try {
    const r = await measure(resolve(file))
    console.log(
      `${basename(file)} (${mb} MB, ${r.count} slides): shown ${r.opened} ms, fonts ready ${r.ready} ms, ` +
        `memory ${r.memoryMB} MB, save ${r.saved.ms} ms${r.saved.ok ? '' : ' (FAILED)'}`,
    )
  } catch (e) {
    console.log(`${basename(file)} (${mb} MB): ${e instanceof Error ? e.message : e}`)
  }
}
