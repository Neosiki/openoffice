// Pen kinds, more colors and note paper (docs/plans/mobile-pdf-study.md): what the pen slot window
// offers and writes with, the table of 36 colors behind [+] in every color row, what of it the
// device remembers, and the note page with its line spacing and paper color.
import { act } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { initInkEngine } from '@genoffice/ink-engine'
import { buildSavePdfRequest } from '../src/renderer/editors/pdf/edit/saveRequest'
import { INK_PRESETS_KEY, loadInkPresets } from '../src/renderer/editors/pdf/features/ink'
import {
  colorName,
  loadRecentColors,
  MORE_COLORS,
  RECENT_COLORS_MAX,
  rememberColor,
} from '../src/renderer/editors/pdf/features/ink/color/colorTable'
import { loadHandHighlighter } from '../src/renderer/editors/pdf/features/ink/handHighlighterPrefs'
import {
  loadPaperChoice,
  NOTE_PAPER_STYLE_KEY,
  paperStyleOf,
} from '../src/renderer/editors/pdf/features/ink/pageTools/notePaper'
import { LANGS } from '@genoffice/i18n'
import { translateMobile, type MobileStringKey } from '../src/renderer/i18n/strings'
import {
  click,
  ko,
  mount,
  open,
  pdf,
  q,
  rest,
  setUp,
  setUpOnce,
  setWidth,
  stroke,
  tearDown,
  tearDownOnce,
} from './helpers/pdfPagePanel'

const BLUE = MORE_COLORS[6 * 3 + 4]!
const press = (testId: string) => {
  if (!q(testId)) click(q('pdf-ink-expand'))
  click(q(testId))
}
/** Opens the window of a tool or a pen slot: on, then pressed again. */
const windowOf = (testId: string) => {
  press(testId)
  press(testId)
}
const back = async () => {
  await rest()
  act(() => void window.dispatchEvent(new PopStateEvent('popstate')))
  await rest()
}
const wave = Array.from({ length: 12 }, (_, i): [number, number] => [
  60 + i * 9,
  120 + Math.sin(i) * 12,
])

beforeAll(async () => {
  setUpOnce()
  await initInkEngine()
})
afterAll(tearDownOnce)
beforeEach(() => {
  setUp()
  setWidth(412)
})
afterEach(tearDown)

async function start() {
  const file = await open(await pdf(2))
  mount(file.doc, { mode: 'edit' })
  await rest()
  return file
}

describe('pen kinds', () => {
  it('writes with the brush and the dashed pen of a slot, and remembers them', async () => {
    const { edit } = await start()
    windowOf('pdf-ink-preset-0')
    for (const kind of ['fountain', 'ballpoint', 'brush', 'dashed']) {
      expect(q(`pdf-ink-kind-${kind}`), kind).not.toBeNull()
    }
    for (const kind of ['brush', 'dashed'] as const) {
      if (!q('pdf-ink-preset-window')) press('pdf-ink-preset-0')
      click(q(`pdf-ink-kind-${kind}`))
      expect(q('pdf-ink-preset-0')!.querySelector(`[data-picture="pen-${kind}"]`)).not.toBeNull()
      expect(q('pdf-ink-preset-0')!.textContent).toContain(
        ko(kind === 'brush' ? 'pdfPensBrush' : 'pdfPensDashed'),
      )
      stroke(q('pdf-ink-write-layer-0')!, wave)
      expect(loadInkPresets().presets[0]!.kind).toBe(kind)
    }
    const { drawings } = buildSavePdfRequest(edit.store.getSnapshot(), edit.getModel())
    expect(drawings!.map((d) => d.kind === 'ink' && d.tool)).toEqual(['brush', 'dashed'])
    expect(drawings!.map((d) => d.kind === 'ink' && Boolean(d.outlines))).toEqual([true, false])
  })

  it('still reads the slots an older version kept', () => {
    window.localStorage.setItem(
      INK_PRESETS_KEY,
      JSON.stringify({
        presets: [
          { kind: 'ballpoint', color: [0, 0, 0], width: 1 },
          { kind: 'quill', color: [0, 0, 0], width: 3 },
        ],
        selected: 1,
      }),
    )
    const { presets, selected } = loadInkPresets()
    expect(presets[0]).toEqual({ kind: 'ballpoint', color: [0, 0, 0], width: 1 })
    expect(presets[1]!.kind).toBe('fountain')
    expect(selected).toBe(1)
  })
})

describe('more colors', () => {
  it('names every color of the table differently, in every language', () => {
    expect(MORE_COLORS).toHaveLength(36)
    for (const lang of LANGS) {
      const t = (key: MobileStringKey, params?: Record<string, string | number>) =>
        translateMobile(lang, key, params)
      const names = MORE_COLORS.map((c) => colorName(t, c))
      expect(new Set(names).size, `${lang}: ${names.join(', ')}`).toBe(36)
    }
    const t = (key: MobileStringKey, params?: Record<string, string | number>) => ko(key, params)
    expect(colorName(t, MORE_COLORS[0]!)).toBe('검정')
    expect(colorName(t, MORE_COLORS[5]!)).toBe('흰색')
    expect(colorName(t, MORE_COLORS[6 * 2 + 4]!)).toBe('진한 파랑')
    expect(colorName(t, [1, 0, 0.05])).toBe('빨강')
  })

  it('takes the place of the pen window, keeps the pick in the slot, and Back returns', async () => {
    const { edit } = await start()
    windowOf('pdf-ink-preset-1')
    expect(q('pdf-more-colors-other')).toBeNull()
    click(q('pdf-more-colors-open'))
    expect(q('pdf-ink-preset-window')).toBeNull()
    expect(q('pdf-more-colors')!.textContent).toContain(ko('pdfPensMoreColorsHint'))
    // nothing was picked yet: no empty row
    expect(q('pdf-more-colors-recent-0')).toBeNull()
    click(q('pdf-more-colors-table-22'))
    expect(q('pdf-more-colors-table-22')!.getAttribute('aria-pressed')).toBe('true')
    expect(loadInkPresets().presets[1]!.color).toEqual(BLUE)

    await back()
    expect(q('pdf-more-colors')).toBeNull()
    expect(q('pdf-ink-preset-window')).not.toBeNull()
    // none of the five is chosen: the color stands beside [+], and the slot says its name
    const other = q('pdf-more-colors-other')!
    expect(other.getAttribute('aria-pressed')).toBe('true')
    expect(other.nextElementSibling).toBe(q('pdf-more-colors-open'))
    expect(q('pdf-ink-preset-1')!.textContent).toContain('파랑')
    // and so does the arrow in the table: an iPhone has no Back
    click(q('pdf-more-colors-open'))
    expect(q('pdf-more-colors-back')!.getAttribute('aria-label')).toBe(ko('pdfTextBack'))
    click(q('pdf-more-colors-back'))
    expect(q('pdf-more-colors')).toBeNull()
    expect(q('pdf-ink-preset-window')).not.toBeNull()
    await back()
    expect(q('pdf-ink-preset-window')).toBeNull()

    stroke(q('pdf-ink-write-layer-0')!, wave)
    expect(edit.store.getSnapshot().drawings[0]!.input).toMatchObject({ color: BLUE })
  })

  it('offers the last picks first, each once, in every color row', async () => {
    for (let i = 6; i < 14; i++) rememberColor(MORE_COLORS[i]!)
    rememberColor(MORE_COLORS[12]!)
    expect(loadRecentColors()).toHaveLength(RECENT_COLORS_MAX)
    expect(loadRecentColors().slice(0, 3)).toEqual([12, 13, 11].map((i) => MORE_COLORS[i]))

    const { edit } = await start()
    windowOf('pdf-tool-handHighlighter')
    click(q('pdf-more-colors-open'))
    click(q('pdf-more-colors-recent-1'))
    expect(loadHandHighlighter().color).toEqual(MORE_COLORS[13])
    expect(loadRecentColors()[0]).toEqual(MORE_COLORS[13])
    await back()
    await back()
    stroke(q('pdf-ink-write-layer-0')!, wave)
    expect(edit.store.getSnapshot().drawings[0]!.input).toMatchObject({ color: MORE_COLORS[13] })

    windowOf('pdf-tool-highlighter')
    click(q('pdf-more-colors-open'))
    click(q('pdf-more-colors-table-30'))
    await back()
    expect(q('pdf-annot-panel')).not.toBeNull()
    expect(q('pdf-more-colors-other')).not.toBeNull()
  })
})

describe('note paper', () => {
  it('leaves out of the request what is medium and white', () => {
    expect(paperStyleOf({ paper: 'dots', spacing: 'medium', tone: 'white' })).toBeUndefined()
    expect(paperStyleOf({ paper: 'week', spacing: 'wide', tone: 'cream' })).toEqual({
      spacing: 'wide',
      tone: 'cream',
    })
    // blank paper has no lines, whatever was chosen before it
    expect(paperStyleOf({ paper: 'blank', spacing: 'wide', tone: 'white' })).toBeUndefined()
  })

  it('inserts the chosen paper, shows it before the save, and remembers the choice', async () => {
    const { edit } = await start()
    const openSheet = () => {
      press('pdf-ink-more')
      click(q('pdf-ink-more-pdfEdit-pages'))
      click(q('pdf-pages-note'))
    }
    openSheet()
    expect(document.querySelectorAll('[data-testid^="pdf-ink-note-paper-"]')).toHaveLength(8)
    click(q('pdf-ink-note-paper-blank'))
    expect(q('pdf-ink-note-spacing-wide')).toBeNull()
    click(q('pdf-ink-note-paper-cornell'))
    click(q('pdf-ink-note-spacing-narrow'))
    click(q('pdf-ink-note-tone-cream'))
    expect(q('pdf-ink-note-insert')!.textContent).toBe(ko('pdfPensPaperInsert', { n: 1 }))
    click(q('pdf-ink-note-insert'))
    await rest()
    const blank = edit.store.getSnapshot().blankPages[0]!.input
    expect(blank).toMatchObject({
      paper: 'cornell',
      paperStyle: { spacing: 'narrow', tone: 'cream' },
    })
    const request = buildSavePdfRequest(edit.store.getSnapshot(), edit.getModel())
    expect(request.blankPages![0]).toMatchObject({ paperStyle: { spacing: 'narrow' } })
    const paper = document.querySelector<HTMLElement>('[data-testid="pdf-note-paper"]')!
    expect(paper.dataset).toMatchObject({ paper: 'cornell', tone: 'cream' })
    // three heavier rules part the page
    expect(paper.querySelectorAll('g:nth-of-type(2) line')).toHaveLength(3)

    expect(loadPaperChoice()).toEqual({ paper: 'cornell', spacing: 'narrow', tone: 'cream' })
    openSheet()
    expect(q('pdf-ink-note-tone-cream')!.getAttribute('aria-checked')).toBe('true')
    window.localStorage.setItem(NOTE_PAPER_STYLE_KEY, 'null')
    expect(loadPaperChoice()).toEqual({ paper: 'cornell', spacing: 'medium', tone: 'white' })
  })
})
