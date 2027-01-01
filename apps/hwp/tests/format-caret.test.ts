/**
 * After a character or paragraph format the caret is drawn where the text went
 * (studio-format-caret, studio-format-caret-place). The studio keeps the position and the block
 * over a format and so never asked for the caret's place again: aligned text moved, its caret
 * stayed. Runs the studio's own CursorState, with the build's patches, on the vendored engine.
 */
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import ts from 'typescript'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'
import { STUDIO_PATCHES, applyPatch, patchTargets } from '../scripts/rhwp-patches.mjs'

const require = createRequire(import.meta.url)
const core = JSON.parse(
  readFileSync(join(__dirname, '..', '..', '..', 'vendor', 'rhwp-core', 'package.json'), 'utf8'),
) as { rhwp: { tag: string } }
const engine = join(
  __dirname,
  '../node_modules/.cache/rhwp-studio',
  core.rhwp.tag,
  'rhwp-studio/src/engine',
)

interface Rect {
  pageIndex: number
  x: number
  y: number
}
interface Caret {
  moveTo(pos: object): void
  moveToHit(pos: object): void
  moveToLineEnd(): void
  setAnchor(): void
  refreshPlace(): void
  hasSelection(): boolean
  getRect(): Rect
  getPosition(): { paragraphIndex: number; charOffset: number }
}

function patched(name: string): string {
  const file = join(engine, name)
  return STUDIO_PATCHES.filter((patch) => patchTargets(patch, file)).reduce(
    (code, patch) => applyPatch(patch, code),
    readFileSync(file, 'utf8'),
  )
}

describe('the format command', () => {
  it('asks for the caret again and leaves the move to the other commands', () => {
    const source = [
      "          if (desc.command.type !== 'applyParaFormat') {",
      '            this.cursor.moveTo(newPos);',
      '            this.cursor.resetPreferredX();',
      '          }',
      '          // [#4162] 삽입으로 캐럿이 전진한 것은 "이동"이 아니므로 예약을 이어간다.',
    ].join('\n')
    expect(applyPatch('studio-format-caret', source)).toContain(
      '          } else {\n' +
        '            // ieum: the text under the caret moved, though the caret did not move in it\n' +
        '            this.cursor.refreshPlace();\n          }\n',
    )
  })
})

// only where a build has fetched the studio's source
describe.skipIf(!existsSync(engine))('the caret after a format', () => {
  let CursorState: new (wasm: object) => Caret
  let doc: HwpDocument
  let caret: Caret
  const at = (charOffset: number) => ({ sectionIndex: 0, paragraphIndex: 0, charOffset })
  const truth = (charOffset: number) => JSON.parse(doc.getCursorRect(0, 0, charOffset)) as Rect
  const align = (alignment: string) => doc.applyParaFormat(0, 0, JSON.stringify({ alignment }))

  beforeAll(async () => {
    await init({
      module_or_path: readFileSync(join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')),
    })
    const { outputText } = ts.transpileModule(patched('cursor.ts'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    })
    const module = { exports: {} as { CursorState: typeof CursorState } }
    // the helpers of the other files are for cells and blocks, which these do not reach
    new Function('module', 'exports', 'require', outputText)(module, module.exports, () => ({}))
    CursorState = module.exports.CursorState
  })
  beforeEach(() => {
    doc = HwpDocument.createEmpty()
    doc.createBlankDocument()
    caret = new CursorState({
      getCursorRect: (s: number, p: number, o: number) => JSON.parse(doc.getCursorRect(s, p, o)),
      getLineInfo: (s: number, p: number, o: number) => JSON.parse(doc.getLineInfo(s, p, o)),
      getCursorRectOnLine: (...args: Parameters<HwpDocument['getCursorRectOnLine']>) =>
        JSON.parse(doc.getCursorRectOnLine(...args)),
    })
    return () => doc.free()
  })

  it.each(['right', 'center'])('goes with the text (%s)', (alignment) => {
    doc.insertText(0, 0, 0, '교과협의록')
    caret.moveTo(at(2))
    const before = caret.getRect()
    align(alignment)
    // the studio's own state: still where the text was
    expect(caret.getRect().x).toBe(before.x)
    caret.refreshPlace()
    expect(caret.getRect()).toEqual(truth(2))
    expect(caret.getRect().x).toBeGreaterThan(before.x + 50)
    expect(caret.getPosition()).toMatchObject(at(2))
  })

  it('keeps the block', () => {
    doc.insertText(0, 0, 0, '교과협의록')
    caret.moveTo(at(1))
    caret.setAnchor()
    caret.moveTo(at(4))
    align('right')
    caret.refreshPlace()
    expect(caret.hasSelection()).toBe(true)
    expect(caret.getRect()).toEqual(truth(4))
  })

  it('does not go back to the place a click gave', () => {
    doc.insertText(0, 0, 0, '교과협의록')
    caret.moveToHit({ ...at(2), cursorRect: { ...truth(2), pageIndex: 3 } })
    align('right')
    caret.refreshPlace()
    expect(caret.getRect()).toEqual(truth(2))
  })

  it('stays at the end of a wrapped line', () => {
    doc.insertText(0, 0, 0, '가나다라 마바사아 '.repeat(20))
    caret.moveTo(at(1))
    const line = caret.getRect().y
    caret.moveToLineEnd()
    const end = caret.getPosition().charOffset
    expect(end).toBeLessThan(200)
    align('center')
    caret.refreshPlace()
    // not at the start of the next line, which has the same offset
    expect(Math.abs(caret.getRect().y - line)).toBeLessThan(2)
    expect(caret.getPosition().charOffset).toBe(end)
  })

  it('keeps its offset when the line now ends elsewhere', () => {
    const text = '가나다라 마바사아 '.repeat(20)
    doc.insertText(0, 0, 0, text)
    caret.moveTo(at(1))
    caret.moveToLineEnd()
    const end = caret.getPosition().charOffset
    doc.applyCharFormat(0, 0, 0, text.length, JSON.stringify({ fontSize: 1700 }))
    caret.refreshPlace()
    expect(caret.getPosition().charOffset).toBe(end)
    expect(caret.getRect()).toEqual(truth(end))
  })
})
