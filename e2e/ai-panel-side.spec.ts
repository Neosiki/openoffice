import { test, expect, chromium } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

// Use each app's production styles in a minimal editor layout. Browser geometry
// catches grid/flex ordering and resize handles that jsdom cannot measure.
for (const app of ['docs', 'sheets', 'slides', 'pdf', 'markdown', 'html']) {
  test(`${app}: switching AI panel sides preserves navigation and the collapsed rail`, async () => {
    const browser = await chromium.launch()
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
      const sheets = app === 'sheets'
      const panelClass = app === 'docs' || app === 'slides' ? 'ai-panel' : 'copilot'
      await page.setContent(
        `<div class="app-shell"><div class="${sheets ? 'sheet-body' : 'app-main'}" style="width:1000px;height:600px">` +
          (sheets
            ? '<aside class="copilot"><div class="ai-panel-resizer"></div><button class="ai-panel-collapse"><svg width="16" height="16"></svg></button>AI chat</aside>'
            : `<div class="ai-dock"><aside class="${panelClass}" style="width:360px"><div class="ai-panel-resizer"></div><button class="ai-panel-collapse"><svg width="16" height="16"></svg></button>AI chat</aside><button class="ai-rail" style="display:none">AI</button></div>`) +
          '<div class="fixture-document" style="flex:1;min-width:0;display:flex"><nav style="width:160px">Navigation</nav><article style="flex:1">Document</article></div></div></div>',
      )
      for (const path of [
        'packages/ui/src/tokens.css',
        'packages/ui/src/ai-panel-prefs.css',
        `apps/${app}/src/renderer/styles.css`,
      ]) {
        await page.addStyleTag({ content: await readFile(join(__dirname, '..', path), 'utf8') })
      }
      const dock = page.locator(sheets ? '.copilot' : '.ai-dock')
      const document = page.locator('.fixture-document')
      const nav = page.locator('nav')
      for (const side of ['left', 'right', 'left']) {
        await page.evaluate((side) => {
          document.documentElement.dataset.aiPanelSide = side
        }, side)
        const iconTransform = await page
          .locator('.ai-panel-collapse svg')
          .evaluate((icon) => getComputedStyle(icon).transform)
        expect(iconTransform).toBe(side === 'right' ? 'matrix(-1, 0, 0, 1, 0, 0)' : 'none')
        await expect.poll(async () => Math.round((await dock.boundingBox())!.width)).toBe(360)
        const box = (await dock.boundingBox())!
        const docBox = (await document.boundingBox())!
        expect(side === 'left' ? box.x < docBox.x : box.x > docBox.x).toBe(true)
        expect((await nav.boundingBox())!.x).toBeCloseTo(docBox.x, 0)
        const handle = (await page.locator('.ai-panel-resizer').boundingBox())!
        expect(
          Math.abs(
            side === 'right' ? handle.x - box.x : handle.x + handle.width - box.x - box.width,
          ),
        ).toBeLessThanOrEqual(4)
      }
      await page.evaluate((sheets) => {
        document.documentElement.dataset.aiPanelSide = 'right'
        if (sheets) {
          document.querySelector('.app-shell')!.classList.add('copilot-collapsed')
          document.querySelector('.copilot')!.classList.add('collapsed')
        } else {
          document.querySelector('.ai-dock')!.classList.add('collapsed')
          ;(document.querySelector('aside') as HTMLElement).style.display = 'none'
          ;(document.querySelector('.ai-rail') as HTMLElement).style.display = 'flex'
        }
      }, sheets)
      await expect.poll(async () => Math.round((await dock.boundingBox())!.width)).toBe(34)
      expect((await dock.boundingBox())!.x).toBeGreaterThan((await document.boundingBox())!.x)
    } finally {
      await browser.close()
    }
  })
}

// The panel is zoomed by the interface scale, so its grid column has to grow and
// shrink with it: otherwise the panel covers the sheet or leaves a gap beside it.
test('sheets: the AI panel fills its column on both sides at every interface scale', async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
    await page.setContent(
      '<div class="app-shell"><div class="sheet-body" style="width:1000px;height:600px;transition:none">' +
        '<aside class="copilot">AI chat</aside><div class="fixture-document">Document</div></div></div>',
    )
    for (const path of [
      'packages/ui/src/tokens.css',
      'packages/ui/src/ai-panel-prefs.css',
      'apps/sheets/src/renderer/styles.css',
    ]) {
      await page.addStyleTag({ content: await readFile(join(__dirname, '..', path), 'utf8') })
    }
    const measure = (side: string, scale: string) =>
      page.evaluate(
        ([side, scale]) => {
          document.documentElement.dataset.aiPanelSide = side
          document.documentElement.style.setProperty('--ui-scale', scale!)
          const box = (selector: string) =>
            document.querySelector(selector)!.getBoundingClientRect()
          const panel = box('.copilot')
          const sheet = box('.fixture-document')
          const between = side === 'right' ? panel.left - sheet.right : sheet.left - panel.right
          return [panel.width, sheet.width, between].map(Math.round)
        },
        [side, scale],
      )
    for (const side of ['left', 'right']) {
      for (const scale of [0.8, 1, 1.25, 1.5]) {
        expect(await measure(side, String(scale)), `${side} at ${scale}`).toEqual([
          360 * scale,
          1000 - 360 * scale,
          0,
        ])
      }
    }
    // a screen that never got a scale keeps the two columns
    expect(await measure('right', 'initial')).toEqual([360, 640, 0])
  } finally {
    await browser.close()
  }
})

// Without a panel on screen the sheet takes the whole body. The class names and the
// missing panel element are what ExcelShell and AiChatPanel render in each state.
test('sheets: no blank strip is left on either side when the AI panel is off or presenting', async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
    await page.setContent(
      '<div id="shell"><div id="body" style="width:1000px;height:600px;transition:none">' +
        '<aside>AI chat</aside><div class="sheet-main">Sheet</div></div></div>',
    )
    for (const path of [
      'packages/ui/src/tokens.css',
      'packages/ui/src/ai-panel-prefs.css',
      'apps/sheets/src/renderer/styles.css',
    ]) {
      await page.addStyleTag({ content: await readFile(join(__dirname, '..', path), 'utf8') })
    }
    const states = [
      { name: 'open', shell: '', body: '', aside: 'copilot', panel: 360 },
      {
        name: 'collapsed',
        shell: 'copilot-collapsed',
        body: '',
        aside: 'copilot collapsed',
        panel: 34,
      },
      { name: 'off', shell: 'copilot-collapsed', body: 'ai-dock-off', aside: null, panel: 0 },
      { name: 'presenting, open', shell: 'sheet-presenting', body: '', aside: 'copilot', panel: 0 },
      {
        name: 'presenting, collapsed',
        shell: 'copilot-collapsed sheet-presenting',
        body: '',
        aside: 'copilot collapsed',
        panel: 0,
      },
      {
        name: 'presenting, off',
        shell: 'copilot-collapsed sheet-presenting',
        body: 'ai-dock-off',
        aside: null,
        panel: 0,
      },
    ]
    for (const side of ['left', 'right']) {
      for (const state of states) {
        const measured = await page.evaluate(
          ([side, state]) => {
            document.documentElement.dataset.aiPanelSide = side
            document.querySelector('#shell')!.className = `app-shell ${state.shell}`
            const body = document.querySelector('#body')!
            body.className = `sheet-body ${state.body}`
            body.querySelector('aside')?.remove()
            if (state.aside) {
              const aside = document.createElement('aside')
              aside.className = state.aside
              body.prepend(aside)
            }
            const main = body.querySelector('.sheet-main')!.getBoundingClientRect()
            return {
              panel: Math.round(body.querySelector('aside')?.getBoundingClientRect().width ?? 0),
              sheet: Math.round(main.width),
              sheetStart: Math.round(main.left - body.getBoundingClientRect().left),
            }
          },
          [side, state] as const,
        )
        expect.soft(measured, `${side}, ${state.name}`).toEqual({
          panel: state.panel,
          sheet: 1000 - state.panel,
          sheetStart: side === 'left' ? state.panel : 0,
        })
      }
    }
  } finally {
    await browser.close()
  }
})

// The mind map docks its panels inside a padded stage: the map card, then the
// theme/format/note panel, then the AI dock (last in the DOM). Only the AI dock
// follows the setting; with no setting yet it stands on the left like the others.
test('mindmap: the AI dock follows the side setting and the side panels stay at the end', async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
    await page.setContent(
      '<div class="app" style="width:1100px;height:600px;display:flex;flex-direction:column">' +
        '<main class="mm-stage"><div class="mm-card">Map</div>' +
        '<aside class="mm-theme-panel" style="width:220px">Theme</aside>' +
        '<div class="ai-dock"><aside class="copilot" style="width:100%"><div class="ai-panel-resizer"></div>' +
        '<button class="ai-panel-collapse"><svg width="16" height="16"></svg></button>AI chat</aside></div>' +
        '</main></div>',
    )
    for (const path of [
      'packages/ui/src/tokens.css',
      'packages/ui/src/ai-panel-prefs.css',
      'apps/mindmap/src/renderer/styles.css',
      'apps/mindmap/src/renderer/ai/ai-panel.css',
    ]) {
      await page.addStyleTag({ content: await readFile(join(__dirname, '..', path), 'utf8') })
    }
    const dock = page.locator('.ai-dock')
    const card = page.locator('.mm-card')
    const theme = page.locator('.mm-theme-panel')
    for (const side of [null, 'right', 'left']) {
      await page.evaluate((side) => {
        if (side) document.documentElement.dataset.aiPanelSide = side
        else delete document.documentElement.dataset.aiPanelSide
      }, side)
      const right = side === 'right'
      const iconTransform = await page
        .locator('.ai-panel-collapse svg')
        .evaluate((icon) => getComputedStyle(icon).transform)
      expect(iconTransform).toBe(right ? 'matrix(-1, 0, 0, 1, 0, 0)' : 'none')
      await expect.poll(async () => Math.round((await dock.boundingBox())!.width)).toBe(360)
      const box = (await dock.boundingBox())!
      const cardBox = (await card.boundingBox())!
      const themeBox = (await theme.boundingBox())!
      // the theme panel stays between the map and the window's right edge
      expect(themeBox.x).toBeGreaterThan(cardBox.x)
      if (right) expect(box.x).toBeGreaterThan(themeBox.x)
      else expect(box.x + box.width).toBeLessThanOrEqual(cardBox.x)
      // the resizer sits on the edge that faces the map
      const handle = (await page.locator('.ai-panel-resizer').boundingBox())!
      expect(
        Math.abs(right ? handle.x - box.x : handle.x + handle.width - box.x - box.width),
      ).toBeLessThanOrEqual(4)
    }
    await page.evaluate(() => {
      document.querySelector('.ai-dock')!.classList.add('collapsed')
    })
    await expect.poll(async () => Math.round((await dock.boundingBox())!.width)).toBe(34)
    expect((await dock.boundingBox())!.x).toBeLessThan((await card.boundingBox())!.x)
  } finally {
    await browser.close()
  }
})
