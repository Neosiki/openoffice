/**
 * A paragraph whose text is all taken out goes on in the look the text ended in, as in Hangul
 * (studio-emptied-look, studio-plugin/emptied-look.mjs; issue 1367). The engine did that in every
 * paragraph but those that begin with settings, such as a document's first. Runs the studio's own
 * delete commands, history and bridge, with the build's patches, on the vendored engine.
 */
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import ts from 'typescript'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'
import { STUDIO_PATCHES, applyPatch, patchTargets } from '../scripts/rhwp-patches.mjs'
import * as cellEdits from '../studio-plugin/cell-edits.mjs'
import * as headerFooterCells from '../studio-plugin/header-footer-cells.mjs'

const require = createRequire(import.meta.url)
const core = JSON.parse(
  readFileSync(join(__dirname, '..', '..', '..', 'vendor', 'rhwp-core', 'package.json'), 'utf8'),
) as { rhwp: { tag: string } }
const studio = join(
  __dirname,
  '../node_modules/.cache/rhwp-studio',
  core.rhwp.tag,
  'rhwp-studio/src',
)

/** The app's modules the commands go through. */
const OURS: Record<string, object> = {
  [cellEdits.CELL_EDITS_MODULE]: cellEdits,
  [headerFooterCells.HEADER_FOOTER_CELLS_MODULE]: headerFooterCells,
}

/** The engine's binding, packages and the app's other modules: nothing here goes through them. */
const NOT_USED = new Proxy({}, { get: () => () => ({}) })

/** The studio's module at a path under its src, with the modules it imports. */
function load(path: string, loaded = new Map<string, object>()): any {
  const file = join(studio, `${path.replace(/\.ts$/, '')}.ts`)
  const known = loaded.get(file)
  if (known) return known
  if (!existsSync(file)) return NOT_USED
  const module = { exports: {} }
  loaded.set(file, module.exports)
  const source = STUDIO_PATCHES.filter((patch) => patchTargets(patch, file)).reduce(
    (code, patch) => applyPatch(patch, code),
    readFileSync(file, 'utf8'),
  )
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  })
  const body = outputText.replaceAll('import.meta', '({ env: {} })')
  new Function('module', 'exports', 'require', body)(module, module.exports, (id: string) => {
    if (OURS[id]) return OURS[id]
    if (id.startsWith('@/')) return load(id.slice(2), loaded)
    return id.startsWith('.') ? load(join(dirname(path), id), loaded) : NOT_USED
  })
  return module.exports
}

interface Place {
  sectionIndex: number
  paragraphIndex: number
  charOffset: number
  parentParaIndex?: number
  controlIndex?: number
  cellIndex?: number
  cellParaIndex?: number
}

const BIG = JSON.stringify({ fontSize: 2000, bold: true })

// only where a build has fetched the studio's source
describe.skipIf(!existsSync(studio))('an emptied paragraph', () => {
  let commands: Record<string, new (...args: any[]) => any>
  let replaceText: (wasm: object, pos: Place, count: number, text: string) => object
  let CommandHistory: new () => any
  let WasmBridge: { prototype: object }
  let doc: HwpDocument
  let wasm: any
  let history: any

  const at = (paragraphIndex: number, charOffset: number): Place => ({
    sectionIndex: 0,
    paragraphIndex,
    charOffset,
  })
  const text = (para = 0) => doc.getTextRange(0, para, 0, doc.getParagraphLength(0, para))
  const look = (para = 0, offset = 0, of = doc) => {
    const { fontSize, bold } = JSON.parse(of.getCharPropertiesAt(0, para, offset))
    return `${fontSize / 100}${bold ? ' bold' : ''}`
  }
  const run = (name: string, ...args: unknown[]) =>
    history.execute(new commands[name](...args), wasm)
  const backspace = (para: number, from: number) => {
    for (let offset = from - 1; offset >= 0; offset -= 1)
      run('DeleteTextCommand', at(para, offset), 1, 'backward')
  }
  const type = (value: string, para = 0) => run('InsertTextCommand', at(para, 0), value)

  beforeAll(async () => {
    await init({
      module_or_path: readFileSync(join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')),
    })
    const loaded = new Map<string, object>()
    commands = load('engine/command', loaded)
    replaceText = (commands as any).replaceTextWithMutationEffects
    CommandHistory = load('engine/history', loaded).CommandHistory
    WasmBridge = load('core/wasm-bridge', loaded).WasmBridge
  })
  beforeEach(() => {
    doc = HwpDocument.createEmpty()
    doc.createBlankDocument()
    wasm = Object.create(WasmBridge.prototype)
    wasm.doc = doc
    history = new CommandHistory()
    doc.insertText(0, 0, 0, '안녕하세요')
    doc.applyCharFormat(0, 0, 0, 5, BIG)
    return () => doc.free()
  })

  it('goes on in its look after Backspace, and an undo brings both back', () => {
    backspace(0, 5)
    expect([text(), look()]).toEqual(['', '20 bold'])
    type('네')
    expect([text(), look()]).toEqual(['네', '20 bold'])
    while (history.canUndo()) history.undo(wasm)
    expect([text(), look(), look(0, 4)]).toEqual(['안녕하세요', '20 bold', '20 bold'])
    while (history.canRedo()) history.redo(wasm)
    expect([text(), look()]).toEqual(['네', '20 bold'])
  })

  it('goes on in its look after Delete', () => {
    for (let i = 0; i < 5; i += 1) run('DeleteTextCommand', at(0, 0), 1, 'forward')
    expect([text(), look()]).toEqual(['', '20 bold'])
  })

  it('is written on in the look its text ended in, and one undo restores every look', () => {
    doc.applyCharFormat(0, 0, 0, 3, JSON.stringify({ fontSize: 1000, bold: false }))
    run('DeleteSelectionCommand', at(0, 0), at(0, 5))
    expect([text(), look()]).toEqual(['', '20 bold'])
    history.undo(wasm)
    expect([text(), look(0, 0), look(0, 2), look(0, 3)]).toEqual([
      '안녕하세요',
      '10',
      '10',
      '20 bold',
    ])
    history.redo(wasm)
    expect(look()).toBe('20 bold')
  })

  it('goes back to an empty paragraph of the old look when all is undone', () => {
    const fresh = HwpDocument.createEmpty()
    fresh.createBlankDocument()
    wasm.doc = fresh
    const typed = at(0, 0)
    run('InsertTextCommand', typed, '가', undefined, { fontSize: 2000, bold: true })
    run('DeleteTextCommand', typed, 1, 'backward')
    expect(look(0, 0, fresh)).toBe('20 bold')
    while (history.canUndo()) history.undo(wasm)
    expect([fresh.getParagraphLength(0, 0), look(0, 0, fresh)]).toEqual([0, '10'])
    fresh.free()
  })

  it('is the last one as it was when several are taken out', () => {
    doc.splitParagraph(0, 0, 5)
    doc.insertText(0, 1, 0, '둘째')
    doc.applyCharFormat(0, 1, 0, 2, JSON.stringify({ fontSize: 1500, bold: false }))
    doc.splitParagraph(0, 1, 2)
    doc.insertText(0, 2, 0, '셋째')
    doc.applyCharFormat(0, 2, 0, 2, JSON.stringify({ fontSize: 3000 }))
    run('DeleteSelectionCommand', at(0, 0), at(1, 2))
    expect([doc.getParagraphCount(0), text(), look()]).toEqual([2, '', '15'])
    expect([text(1), look(1)]).toEqual(['셋째', '30'])
    history.undo(wasm)
    expect([text(0), look(0), text(1), look(1)]).toEqual(['안녕하세요', '20 bold', '둘째', '15'])
  })

  it.each([
    ['Backspace', 'MergeParagraphCommand', 1],
    ['Delete', 'MergeNextParagraphCommand', 0],
  ])('keeps the look of an emptied one joined to a blank first line (%s)', (_key, name, para) => {
    doc.deleteText(0, 0, 0, 5)
    doc.setCharShapeId(0, 0, 0, 0, 0)
    doc.splitParagraph(0, 0, 0)
    doc.insertText(0, 1, 0, '가')
    doc.applyCharFormat(0, 1, 0, 1, BIG)
    backspace(1, 1)
    run(name, at(para, 0))
    expect([doc.getParagraphCount(0), look()]).toEqual([1, '20 bold'])
    history.undo(wasm)
    expect([doc.getParagraphCount(0), look(0), look(1)]).toEqual([2, '10', '20 bold'])
  })

  it('keeps the look through a composition over the whole text', () => {
    backspace(0, 5)
    replaceText(wasm, at(0, 0), 0, 'ㄴ')
    replaceText(wasm, at(0, 0), 1, '네')
    expect([text(), look()]).toEqual(['네', '20 bold'])
  })

  it('keeps the look of a composition that is taken back', () => {
    doc.deleteText(0, 0, 0, 5)
    replaceText(wasm, at(0, 0), 0, 'ㄴ')
    // the size picked at the empty line, as the studio gives it to the composed letter
    doc.applyCharFormat(0, 0, 0, 1, BIG)
    replaceText(wasm, at(0, 0), 1, '')
    expect([text(), look()]).toEqual(['', '20 bold'])
  })

  it('leaves the other letters and paragraphs alone', () => {
    doc.splitParagraph(0, 0, 5)
    doc.insertText(0, 1, 0, '다음')
    doc.applyCharFormat(0, 1, 0, 2, JSON.stringify({ fontSize: 1000, bold: false }))
    doc.applyCharFormat(0, 0, 0, 1, JSON.stringify({ fontSize: 1000, bold: false }))
    run('DeleteTextCommand', at(0, 0), 2, 'forward')
    expect([text(), look()]).toEqual(['하세요', '20 bold'])
    run('DeleteTextCommand', at(0, 1), 2, 'forward')
    expect([text(), look()]).toEqual(['하', '20 bold'])
    backspace(0, 1)
    expect([text(1), look(1)]).toEqual(['다음', '10'])
    expect(JSON.parse(doc.getStyleAt(0, 0)).id).toBe(0)
  })

  it('writes the look into the file', () => {
    backspace(0, 5)
    for (const saved of [doc.exportHwp(), doc.exportHwpx()]) {
      const again = new HwpDocument(saved)
      expect([again.getParagraphLength(0, 0), look(0, 0, again)]).toEqual([0, '20 bold'])
      again.insertText(0, 0, 0, '네')
      expect(look(0, 0, again)).toBe('20 bold')
      again.free()
    }
  })

  it('goes on in its look in a table cell', () => {
    const made = JSON.parse(doc.createTable(0, 0, 5, 2, 2))
    const cell = (charOffset: number, cellParaIndex = 0): Place => ({
      ...at(cellParaIndex, charOffset),
      parentParaIndex: made.paraIdx,
      controlIndex: made.controlIdx,
      cellIndex: 0,
      cellParaIndex,
    })
    const inCell = () => {
      const props = doc.getCellCharPropertiesAt(0, made.paraIdx, made.controlIdx, 0, 0, 0)
      return JSON.parse(props).fontSize
    }
    doc.insertTextInCell(0, made.paraIdx, made.controlIdx, 0, 0, 0, '칸글')
    doc.applyCharFormatInCell(0, made.paraIdx, made.controlIdx, 0, 0, 0, 2, BIG)
    run('DeleteTextCommand', cell(1), 1, 'backward')
    run('DeleteTextCommand', cell(0), 1, 'backward')
    expect(inCell()).toBe(2000)
    history.undo(wasm)
    expect(inCell()).toBe(2000)
    run('DeleteSelectionCommand', cell(0), cell(1))
    expect(inCell()).toBe(2000)
    run('InsertTextCommand', cell(0), '새')
    expect(inCell()).toBe(2000)
  })
})
