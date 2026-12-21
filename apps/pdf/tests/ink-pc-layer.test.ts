/**
 * The PC ink page layer and ribbon on screen (spec S12, S14): a press before the
 * handwriting engine is ready is refused with a notice instead of vanishing, signatures
 * are not offered to the no-tool pick, and the color chips are named in the UI language.
 */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { InkLayer, type InkLayerProps } from '../src/renderer/ink/InkLayer'
import { InkRibbon, type InkRibbonLabels } from '../src/renderer/ink/InkRibbon'
import { DEFAULT_INK_PREFS, inkColorNames } from '../src/renderer/ink/ink-prefs'
import type { TextBoxItem } from '../src/renderer/ink/ink-textbox'
import type { SavedFreeTextRead, SavedInkRead } from '../src/shared/saved-annots'
import { createI18n } from '@genoffice/i18n'
import { strings } from '../src/renderer/i18n/strings'

const engine = vi.hoisted(() => ({ ready: true }))
vi.mock('@genoffice/ink-engine', async (importOriginal) => {
  const real = await importOriginal<typeof import('@genoffice/ink-engine')>()
  return { ...real, isInkEngineReady: () => engine.ready }
})

const translate = createI18n(strings)
const tKo = (key: string) => translate('ko', key as never)
const COLOR_NAMES = inkColorNames((key) => tKo(key))

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  engine.ready = true
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const savedInk = (over: Partial<SavedInkRead> = {}): SavedInkRead => ({
  type: 'ink',
  pageIndex: 0,
  objNum: 12,
  rect: [0, 0, 300, 300],
  hasReplies: false,
  signature: false,
  paths: [[10, 10, 100, 10]],
  color: [0, 0, 1],
  width: 2,
  tool: 'ballpoint',
  ours: true,
  inkHighlight: false,
  ...over,
})

const savedBox = (over: Partial<SavedFreeTextRead> = {}): SavedFreeTextRead => ({
  type: 'freetext',
  pageIndex: 0,
  objNum: 30,
  rect: [100, 500, 200, 520],
  hasReplies: false,
  signature: false,
  text: 'hello',
  ours: null,
  da: { fontSize: 12, color: [0, 0, 0] },
  ...over,
})

const boxItem = (a: SavedFreeTextRead): TextBoxItem => ({
  key: `S${a.objNum}`,
  pageIndex: 0,
  source: { kind: 'saved', annot: a, move: null },
  rect: a.rect,
  text: a.text,
  style: { font: 'arial', fontSize: 12, bold: false, color: [0, 0, 0] },
  drawnByLayer: false,
})

function layerProps(over: Partial<InkLayerProps> = {}): InkLayerProps {
  return {
    geom: { pw: 600, ph: 800, rot: 0 },
    scale: 1,
    pageWidth: 600,
    pageHeight: 800,
    tool: null,
    prefs: { ...DEFAULT_INK_PREFS },
    savedAnnots: [],
    textBoxes: [],
    selectedTextKey: null,
    editTextKey: null,
    onEditTextOpened: () => {},
    selectable: true,
    selectedSavedKey: null,
    labels: {
      textPlaceholder: 'Type',
      textDone: 'Done',
      textBold: 'Bold',
      textFont: 'Font',
      textSize: 'Size',
      textColor: 'Color',
      selectSaved: 'Select',
      textBoxTarget: 'Box',
      textBoxResize: 'Resize',
      colorNames: COLOR_NAMES,
    },
    onStroke: () => {},
    onErase: () => {},
    onText: async () => true,
    onPrefs: () => {},
    onSelectSaved: () => {},
    onSelectText: () => {},
    onMoveText: () => {},
    onEditText: async () => true,
    onEngineNotReady: () => {},
    ...over,
  }
}

function fire(target: Element, type: string, x: number, y: number, kind = 'pen', id = 3) {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y })
  Object.defineProperty(e, 'pointerType', { value: kind })
  Object.defineProperty(e, 'pointerId', { value: id })
  act(() => {
    target.dispatchEvent(e)
  })
}

const layerSvg = () => host.querySelector('svg.pdf-ink-layer')!

describe('PC ink layer', () => {
  for (const tool of ['pen', 'highlighter', 'eraser'] as const) {
    it(`refuses a ${tool} press before the handwriting engine is ready, with a notice`, () => {
      engine.ready = false
      const onEngineNotReady = vi.fn()
      const onStroke = vi.fn()
      const onErase = vi.fn()
      act(() =>
        root.render(
          createElement(InkLayer, layerProps({ tool, onEngineNotReady, onStroke, onErase })),
        ),
      )
      fire(layerSvg(), 'pointerdown', 50, 50)
      fire(layerSvg(), 'pointermove', 120, 60)
      fire(layerSvg(), 'pointerup', 120, 60)
      expect(onEngineNotReady).toHaveBeenCalledTimes(1)
      expect(onStroke).not.toHaveBeenCalled()
      expect(onErase).not.toHaveBeenCalled()
    })
  }

  it('writes a pen stroke once the engine is ready', () => {
    const onEngineNotReady = vi.fn()
    const onStroke = vi.fn()
    act(() =>
      root.render(createElement(InkLayer, layerProps({ tool: 'pen', onEngineNotReady, onStroke }))),
    )
    fire(layerSvg(), 'pointerdown', 50, 50)
    fire(layerSvg(), 'pointermove', 120, 60)
    fire(layerSvg(), 'pointerup', 120, 60)
    expect(onEngineNotReady).not.toHaveBeenCalled()
    expect(onStroke).toHaveBeenCalledTimes(1)
  })

  it('does not offer signatures to the no-tool pick', () => {
    const sig = savedInk({ objNum: 13, signature: true })
    const sigBox = savedBox({ objNum: 31, signature: true })
    act(() =>
      root.render(
        createElement(
          InkLayer,
          layerProps({
            savedAnnots: [savedInk(), sig],
            textBoxes: [boxItem(savedBox()), boxItem(sigBox)],
          }),
        ),
      ),
    )
    expect(host.querySelectorAll('g.pdf-ink-hit')).toHaveLength(1)
    expect(host.querySelectorAll('.pdf-ink-text-hit')).toHaveLength(1)
  })

  it('names the text box color chips in the UI language', () => {
    const box = savedBox()
    act(() =>
      root.render(
        createElement(
          InkLayer,
          layerProps({ tool: 'textbox', textBoxes: [boxItem(box)], editTextKey: 'S30' }),
        ),
      ),
    )
    const chips = [...host.querySelectorAll('.pdf-ink-swatches .pdf-ink-swatch')]
    expect(chips.length).toBeGreaterThan(0)
    expect(chips[0]!.getAttribute('aria-label')).toBe(COLOR_NAMES.black)
    expect(chips.map((c) => c.getAttribute('aria-label'))).not.toContain('black')
  })
})

describe('PC ink ribbon', () => {
  it('names the color chips in the UI language', () => {
    const labels: InkRibbonLabels = {
      pen: 'Pen',
      penHint: '',
      penMenu: 'Pen menu',
      fountain: '',
      ballpoint: '',
      kind: '',
      width: '',
      color: '',
      highlighter: '',
      highlighterHint: '',
      textBox: '',
      textBoxHint: '',
      eraser: '',
      eraserHint: '',
      colorNames: COLOR_NAMES,
    }
    act(() =>
      root.render(
        createElement(InkRibbon, {
          tool: null,
          prefs: { ...DEFAULT_INK_PREFS },
          disabled: false,
          labels,
          onTool: () => {},
          onPrefs: () => {},
        }),
      ),
    )
    act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Pen menu"]')!.click())
    const names = [...host.querySelectorAll('.pdf-ink-colors .pdf-ink-swatch')].map((c) =>
      c.getAttribute('aria-label'),
    )
    expect(names[0]).toBe(tKo('inkColorBlack'))
    expect(names).not.toContain('black')
  })
})

describe('ink color names', () => {
  it('has every color name in every language', () => {
    for (const lang of Object.keys(strings)) {
      const t = (key: string) => translate(lang as never, key as never)
      for (const name of Object.values(inkColorNames(t))) {
        expect(name, lang).not.toMatch(/^inkColor/)
        expect(name.length, lang).toBeGreaterThan(0)
      }
    }
  })
})
