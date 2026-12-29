/**
 * What the PC converter makes of the samples on a machine without fonts, for
 * tests/pdf-convert-parity.test.ts. Started as `node --import tsx
 * pc-reference.mts <runDir>`: plain Node with no mobile stand-ins, calling
 * packages/pdf2docx the way the PC does. Only the clock is fixed and the font
 * files of this machine are hidden. With `--fonts` they stay visible, to see
 * by hand what a phone's file lacks.
 */
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { join, resolve } from 'node:path'
import { installFixedClock } from '../pdf-engine/deterministic'

const runDir = resolve(process.argv[2] ?? '')
installFixedClock()

if (!process.argv.includes('--fonts')) {
  const isFontFile = (p: unknown) => /\.(ttf|otf|ttc|otc)$/i.test(String(p))
  const real = { readFileSync: fs.readFileSync, openSync: fs.openSync, statSync: fs.statSync }
  for (const name of ['readFileSync', 'openSync', 'statSync'] as const) {
    ;(fs as unknown as Record<string, unknown>)[name] = (p: unknown, ...rest: unknown[]) => {
      if (isFontFile(p)) {
        throw Object.assign(new Error(`ENOENT: hidden from this run, '${String(p)}'`), {
          code: 'ENOENT',
        })
      }
      return (real[name] as (...a: unknown[]) => unknown)(p, ...rest)
    }
  }
  syncBuiltinESMExports()
}

// loaded only now, so they see the hidden files
const { isFamilyInstalled } = await import('../../../../packages/font-metrics/src/index')
const { convertPdfToDocx, convertPdfToXlsx } = await import('../../../../packages/pdf2docx/src')
const { loadPdfium } = await import('../../../../packages/pdf2docx/tests/helpers/wasm')

const pdfium = await loadPdfium()
const results: Record<string, unknown> = {}
for (const file of fs.readdirSync(runDir).filter((name) => name.endsWith('.pdf'))) {
  const pdf = new Uint8Array(fs.readFileSync(join(runDir, file)))
  const { docx, ...word } = await convertPdfToDocx(pdf, { pdfium })
  const { xlsx, ...excel } = await convertPdfToXlsx(pdf, { pdfium })
  fs.writeFileSync(join(runDir, `${file}.docx`), docx)
  fs.writeFileSync(join(runDir, `${file}.xlsx`), xlsx)
  results[file] = { word, excel }
}
const fonts = ['Arial', 'Malgun Gothic', 'DejaVu Sans', 'Liberation Sans'].filter((f) =>
  isFamilyInstalled(f),
)
fs.writeFileSync(join(runDir, 'results.json'), JSON.stringify({ fonts, results }))
process.exit(0)
