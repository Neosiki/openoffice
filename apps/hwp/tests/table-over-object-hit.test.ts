/**
 * A click on a table drawn over a page-sized picture goes to the table (studio-table-over-object-hit,
 * objectUnderTable). Runs the studio's own click test, with the build's patches, on the layouts
 * of the vendored engine. External report 2026-12-16: with a picture laid under each page and a
 * table on it, every click on the table selected the picture.
 */
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import ts from 'typescript'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'
import { STUDIO_PATCHES, applyPatch, patchTargets } from '../scripts/rhwp-patches.mjs'
import * as hancom from '../studio-plugin/hancom-keys.mjs'

const require = createRequire(import.meta.url)

const PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  ),
)
const core = JSON.parse(
  readFileSync(join(__dirname, '..', '..', '..', 'vendor', 'rhwp-core', 'package.json'), 'utf8'),
) as { rhwp: { tag: string } }
const engine = join(
  __dirname,
  '..',
  'node_modules',
  '.cache',
  'rhwp-studio',
  core.rhwp.tag,
  'rhwp-studio',
  'src',
  'engine',
)

interface Ref {
  type: string
}
type Finder = (this: unknown, page: number, x: number, y: number) => Ref | null

function patched(file: string, patches: readonly string[]): string {
  let code = readFileSync(file, 'utf8')
  for (const name of patches) if (patchTargets(name, file)) code = applyPatch(name, code)
  return code
}

const plain = (code: string) =>
  ts.transpileModule(code.replace(/^export /gm, ''), {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText

/** The studio's findPictureAtClick (with its own helpers) as the build patches it. */
function finder(patches: readonly string[]): Finder {
  const policy = plain(patched(join(engine, 'picture-hit-policy.ts'), patches))
  const picture = patched(join(engine, 'input-handler-picture.ts'), patches)
  const start = picture.indexOf('function controlTopKey(')
  const end = picture.indexOf('/** 선택된 개체의 bbox를')
  const body = plain(picture.slice(start, end))
  return new Function(
    'hancom',
    `${policy}\nconst { isResolvableBodyObject, pointHitsVisibleText, objectUnderTable } = hancom;\n${body}\nreturn findPictureAtClick;`,
  )(hancom) as Finder
}

function host(doc: HwpDocument) {
  return {
    wasm: {
      getPageControlLayout: (p: number) => JSON.parse(doc.getPageControlLayout(p)),
      getPageTextLayout: (p: number) => JSON.parse(doc.getPageTextLayout(p)),
      hitTest: (p: number, x: number, y: number) => JSON.parse(doc.hitTest(p, x, y)),
      getParagraphCount: (s: number) => doc.getParagraphCount(s),
    },
    getObjectProperties: (r: { sec: number; ppi: number; ci: number }) =>
      JSON.parse(doc.getPictureProperties(r.sec, r.ppi, r.ci)),
  }
}

interface Box {
  type: string
  x: number
  y: number
  w: number
  h: number
  paraIdx: number
  controlIdx: number
  cells?: Box[]
}

/** A page-sized picture laid under the page, and a 2×2 table with text in its first cell. */
function pageWithPicture(pictureWrap: string, tableInFront: boolean) {
  const doc = HwpDocument.createEmpty()
  doc.createBlankDocument()
  doc.insertText(0, 0, 0, '첫 문단')
  const pic = JSON.parse(
    doc.insertPictureEx(
      JSON.stringify({
        sectionIdx: 0,
        paraIdx: 0,
        charOffset: 0,
        width: 59528,
        height: 84188,
        naturalWidthPx: 1,
        naturalHeightPx: 1,
        extension: 'png',
      }),
      PNG,
    ),
  )
  doc.setPictureProperties(
    0,
    pic.paraIdx,
    pic.controlIdx,
    JSON.stringify({ textWrap: pictureWrap }),
  )
  const table = JSON.parse(
    doc.createTableEx(
      JSON.stringify({ sectionIdx: 0, paraIdx: 0, charOffset: 4, rowCount: 2, colCount: 2 }),
    ),
  )
  doc.insertTextInCell(0, table.paraIdx, table.controlIdx, 0, 0, 0, '칸 글')
  if (tableInFront) {
    doc.setTableProperties(
      0,
      table.paraIdx,
      table.controlIdx,
      JSON.stringify({ treatAsChar: false, textWrap: 'InFrontOfText' }),
    )
  }
  const controls = (): Box[] => JSON.parse(doc.getPageControlLayout(0)).controls
  const image = controls().find((c) => c.type === 'image')!
  // "맨 뒤로": the picture below every other object
  doc.applyShapeZOrderPairs(
    0,
    JSON.stringify([{ ppi: image.paraIdx, ci: image.controlIdx, z: -5 }]),
  )
  const box = controls().find((c) => c.type === 'table')!
  const cell = box.cells![0]
  return {
    doc,
    points: {
      text: [cell.x + 8, cell.y + cell.h / 2] as const,
      blank: [cell.x + cell.w - 10, cell.y + cell.h / 2] as const,
      outside: [box.x + 20, box.y + box.h + 200] as const,
    },
  }
}

const hasStudio = existsSync(join(engine, 'input-handler-picture.ts'))

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

describe.skipIf(!hasStudio)('a click on a table over a page-sized picture', () => {
  const now = () => finder(STUDIO_PATCHES)
  const before = () => finder(STUDIO_PATCHES.filter((n) => n !== 'studio-table-over-object-hit'))
  const pick = (f: Finder, doc: HwpDocument, [x, y]: readonly [number, number]) =>
    f.call(host(doc), 0, x, y)?.type ?? null

  it('goes to the table when both are in front of the text and the picture is at the back', () => {
    const { doc, points } = pageWithPicture('InFrontOfText', true)
    // what the report saw: the picture took the table's clicks
    expect(pick(before(), doc, points.text)).toBe('image')
    expect(pick(now(), doc, points.text)).toBeNull()
    expect(pick(now(), doc, points.blank)).toBeNull()
    // off the table the picture is still picked
    expect(pick(now(), doc, points.outside)).toBe('image')
  })

  it('goes to the table over a picture behind the text, blank cell space too', () => {
    const { doc, points } = pageWithPicture('BehindText', false)
    expect(pick(before(), doc, points.blank)).toBe('image')
    expect(pick(now(), doc, points.text)).toBeNull()
    expect(pick(now(), doc, points.blank)).toBeNull()
    // blank page space below the text still picks the picture behind it
    expect(pick(now(), doc, points.outside)).toBe('image')
  })

  it('keeps the picture when it is drawn over the table', () => {
    const { doc, points } = pageWithPicture('InFrontOfText', false)
    expect(pick(now(), doc, points.text)).toBe('image')
    expect(pick(now(), doc, points.blank)).toBe('image')
  })

  it('transpiles the patched click test without errors', () => {
    const out = ts.transpileModule(
      patched(join(engine, 'input-handler-picture.ts'), STUDIO_PATCHES),
      { compilerOptions: { target: ts.ScriptTarget.ES2022 }, reportDiagnostics: true },
    )
    expect(out.diagnostics ?? []).toEqual([])
  })
})

describe('objectUnderTable', () => {
  const table = {
    type: 'table',
    x: 0,
    y: 0,
    w: 100,
    h: 50,
    plane: 2,
    zOrder: 0,
    stableIndex: [0, 1, 0],
  }
  const picture = {
    type: 'image',
    x: 0,
    y: 0,
    w: 500,
    h: 500,
    secIdx: 0,
    paraIdx: 0,
    controlIdx: 2,
    plane: 1,
    zOrder: 0,
    stableIndex: [0, 0, 2],
  }
  const ref = { type: 'image', sec: 0, ppi: 0, ci: 2 }

  it('finds a table drawn over the picked object at the point', () => {
    expect(hancom.objectUnderTable([table, picture], ref, 10, 10)).toBe(true)
    expect(hancom.objectUnderTable([table, picture], ref, 10, 80)).toBe(false)
  })

  it('leaves objects above the table, in cells, notes and headers alone', () => {
    expect(hancom.objectUnderTable([table, { ...picture, plane: 3 }], ref, 10, 10)).toBe(false)
    expect(
      hancom.objectUnderTable(
        [table, picture],
        { ...ref, cellPath: [{ controlIndex: 0 }] },
        10,
        10,
      ),
    ).toBe(false)
    expect(hancom.objectUnderTable([table, picture], { ...ref, noteRef: {} }, 10, 10)).toBe(false)
    expect(hancom.objectUnderTable([table, picture], { ...ref, headerFooter: {} }, 10, 10)).toBe(
      false,
    )
    expect(hancom.objectUnderTable([{ ...table, headerFooter: {} }, picture], ref, 10, 10)).toBe(
      false,
    )
  })
})
