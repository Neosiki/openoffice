/**
 * A font picked for some text goes to the scripts it is for, as in PowerPoint: a Latin one leaves
 * the Hangul beside it in the Korean font, both while the text is edited and once it is committed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HeuristicMetrics, layoutText, makeViewport, statedPt } from '@genoffice/pptx-render'
import type { Paragraph, TextBody, TextRun } from '@genoffice/pptx-engine'
import { applyEditParagraphs } from '@genoffice/pptx-ops'
import {
  applySelectionFontFamily,
  extractParagraphs,
  populateEditorDom,
  selectionFont,
  selectionRunMarks,
} from '../src/renderer/TextEditOverlay'
import { fontStatusOf } from '../src/renderer/picked-text'
import { facesOf } from '../src/renderer/system-fonts'

const info = vi.hoisted(
  () =>
    new Map([
      ['Arial', { hangul: false, ea: false, cs: true }],
      ['Georgia', { hangul: false, ea: false, cs: false }],
      ['Batang', { ko: '바탕', hangul: true, ea: true, cs: false }],
      ['Old Hangul', { hangul: true, ea: false, cs: false }],
    ]),
)
vi.mock('@genoffice/ui', async (real) => ({
  ...(await real<typeof import('@genoffice/ui')>()),
  createSystemFontSource: () => ({ get: () => ({ families: [], info }) }),
}))

const vp = makeViewport({ cx: 12192000, cy: 6858000 }, 1280)
const theme: Paragraph[] = [
  {
    runs: [
      {
        text: '한글 text',
        fontFamily: 'Malgun Gothic',
        latinFamily: 'Calibri',
        fontImplicit: true,
      },
    ],
  },
]

const layout = (paragraphs: Paragraph[], body: Partial<TextBody> = {}) =>
  layoutText({
    body: { paragraphs, insets: { l: 0, t: 0, r: 0, b: 0 }, ...body },
    boxWidthPx: 800,
    boxHeightPx: 400,
    metrics: new HeuristicMetrics(),
    vp,
  })

/** the text in the editor, all of it selected */
function editor(paragraphs: Paragraph[]): HTMLElement {
  const div = document.createElement('div')
  div.setAttribute('contenteditable', 'true')
  // jsdom doesn't derive isContentEditable from the attribute
  Object.defineProperty(div, 'isContentEditable', { value: true })
  div.className = 'slide-text-editor'
  div.tabIndex = 0
  document.body.appendChild(div)
  populateEditorDom(div, layout(paragraphs).lines)
  div.focus()
  window.getSelection()!.selectAllChildren(div)
  return div
}

/** the run once `fonts` were picked for it one after the other, and committed */
function picked(...fonts: string[]) {
  const div = editor(theme)
  fonts.forEach(applySelectionFontFamily)
  const runs = applyEditParagraphs(theme, extractParagraphs(div, 1))[0]!.runs
  expect(runs).toHaveLength(1)
  return runs[0]!
}

describe('the faces a font fills', () => {
  it('are those of the scripts it declares, and all of them for a font nothing is known of', () => {
    expect(facesOf('Georgia')).toEqual({ latinFont: 'Georgia' })
    expect(facesOf('Arial')).toEqual({ latinFont: 'Arial', csFont: 'Arial' })
    expect(facesOf('Batang')).toEqual({ latinFont: 'Batang', eaFont: 'Batang' })
    // an old Korean font whose file says nothing but its Korean name
    expect(facesOf('Old Hangul')).toEqual({ latinFont: 'Old Hangul', eaFont: 'Old Hangul' })
    const all = { latinFont: 'Elsewhere', eaFont: 'Elsewhere', csFont: 'Elsewhere' }
    expect(facesOf('Elsewhere')).toEqual(all)
  })
})

describe('the font box', () => {
  const says = (...runs: Paragraph['runs']) => fontStatusOf([layout([{ runs }])], 1)
  const [mixed] = theme[0]!.runs

  it('names the font of the Latin letters, and that of Hangul with none among it', () => {
    expect(says({ ...mixed!, fontSize: 20 })).toEqual({
      family: 'Calibri',
      sizePt: 20,
      sizeMixed: false,
    })
    expect(says({ ...mixed!, text: '한글' })!.family).toBe('Malgun Gothic')
    expect(says({ ...mixed!, text: '매출 2025' })!.family).toBe('Calibri')
  })

  it('names none of several, and the smallest size', () => {
    const [small, large] = [12, 30].map((fontSize) => ({ text: `${fontSize}pt `, fontSize }))
    const status = says({ ...small!, fontFamily: 'Arial' }, { ...large!, fontFamily: 'Georgia' })
    expect(status).toEqual({ family: '', sizePt: 12, sizeMixed: true })
  })

  it('names that of blank text, and nothing without any', () => {
    expect(says({ text: ' ', fontSize: 32 })).toMatchObject({ sizePt: 32, sizeMixed: false })
    expect(fontStatusOf([], 1)).toBeNull()
  })

  it('names the size drawn in a box that shrinks its text, and raised text by its own', () => {
    const run = (r: Partial<TextRun>) => ({ runs: [{ text: 'text', fontSize: 18, ...r }] })
    const shrunk = layout([run({})], { autofit: 'shrink', fontScale: 0.625 })
    expect(fontStatusOf([shrunk], 1)!.sizePt).toBe(11)
    expect(statedPt(shrunk.lines[0]!.runs[0]!, 1)).toBe(18)
    for (const r of [run({ baseline: 30 }), run({ cap: 'small' })])
      expect(fontStatusOf([layout([r])], 1)).toMatchObject({ sizePt: 18, sizeMixed: false })
  })

  it('leaves the bullets out', () => {
    const list = layout([
      { runs: [{ text: 'item', fontFamily: 'Georgia' }], bullet: { type: 'char', char: '•' } },
    ])
    expect(list.lines[0]!.runs[0]!.isBullet).toBe(true)
    expect(fontStatusOf([list], 1)!.family).toBe('Georgia')
  })
})

describe('a font picked while text is edited', () => {
  beforeEach(() => document.body.replaceChildren())

  it('a Latin font leaves the Hangul in its own', () => {
    const run = picked('Georgia')
    expect(run).toMatchObject({
      text: '한글 text',
      fontFamily: 'Malgun Gothic',
      latinFamily: 'Georgia',
      latinFont: 'Georgia',
    })
    expect(run.eaFont).toBeUndefined()
  })

  it('a Korean font is for both', () => {
    const run = picked('Batang')
    expect(run).toMatchObject({ fontFamily: 'Batang', latinFont: 'Batang', eaFont: 'Batang' })
    expect(run.latinFamily).toBeUndefined()
    expect(run.csFont).toBeUndefined()
  })

  it('a second pick replaces the faces it fills and no others', () => {
    expect(picked('Batang', 'Arial')).toMatchObject({
      latinFont: 'Arial',
      eaFont: 'Batang',
      csFont: 'Arial',
    })
  })

  it('reaches the first of several pieces of text too', () => {
    const div = editor([
      { runs: [{ text: '가나 ' }, { text: 'bold', bold: true }, { text: ' 끝' }] },
    ])
    const texts: Node[] = []
    const walker = document.createTreeWalker(div, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n)
    // as dragging over the line leaves it: from one text to another
    const last = texts.at(-1)!
    window.getSelection()!.setBaseAndExtent(texts[0]!, 0, last, last.textContent!.length)
    applySelectionFontFamily('Batang')
    for (const run of extractParagraphs(div, 1)[0]!.runs)
      expect(run).toMatchObject({ latinFont: 'Batang', eaFont: 'Batang' })
  })

  it('shows on the text it is for, and the dialog names both', () => {
    const div = editor(theme)
    applySelectionFontFamily('Georgia')
    const marked = [...div.querySelectorAll<HTMLElement>('[data-latin-font]')]
    expect(marked.find((s) => s.textContent === 'text')!.style.fontFamily).toContain('Georgia')
    expect(marked.find((s) => s.textContent === '한')!.style.fontFamily).toBe('')
    expect(selectionRunMarks()).toMatchObject({ latinFont: 'Georgia', eaFont: 'Malgun Gothic' })
  })

  it('at a caret the ribbon names the face of the text there, the dialog both', () => {
    const div = editor(theme)
    const caret = (text: string) => {
      const at = [...div.querySelectorAll<HTMLElement>('[data-layout-fragment]')].find(
        (s) => s.textContent === text,
      )!
      window.getSelection()!.collapse(at.firstChild, 1)
      const { latinFont, eaFont } = selectionRunMarks()!
      return [selectionFont()!.family, latinFont, eaFont]
    }
    expect(caret('text')).toEqual(['Calibri', 'Calibri', 'Malgun Gothic'])
    expect(caret('한')).toEqual(['Malgun Gothic', 'Calibri', 'Malgun Gothic'])
  })

  it('shows on the letters it is for in a line typed in one go', () => {
    const div = editor(theme)
    div.firstElementChild!.textContent = '매출 Sales 2025년'
    window.getSelection()!.selectAllChildren(div)
    applySelectionFontFamily('Georgia')
    const shown = () =>
      [...div.querySelectorAll<HTMLElement>('[data-shown-face]')].map((s) => s.textContent)
    expect(shown()).toEqual(['Sales 2025'])
    const runs = extractParagraphs(div, 1)[0]!.runs
    expect(runs.map((r) => [r.text, r.latinFont, r.fontFamily])).toEqual([
      ['매출 Sales 2025년', 'Georgia', undefined],
    ])
    // the same with the ends of the selection in one text, as dragging over it leaves them
    div.firstElementChild!.textContent = '매출 Sales'
    const text = div.firstElementChild!.firstChild!
    window.getSelection()!.setBaseAndExtent(text, 1, text, 5)
    applySelectionFontFamily('Georgia')
    expect(shown()).toEqual(['Sa'])
    expect(div.textContent).toBe('매출 Sales')
    expect(window.getSelection()!.toString()).toBe('출 Sa')
  })
})
