import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { test } from 'vitest'
import { generateDocx } from '../src/generate'
import { createRenderContext } from '../src/generate/render-context'

async function documentXml(ir: unknown[], options: Record<string, unknown> = {}) {
  const buffer = await generateDocx(ir, {}, options)
  const zip = await JSZip.loadAsync(buffer)
  return (await zip.file('word/document.xml')?.async('string')) ?? ''
}

test('writes an HR border in OOXML eighths of a point, matching other borders', async () => {
  const context = createRenderContext({})
  assert.equal(context.pxToBorderEighths(4), 24)
  const xml = await documentXml([{ type: 'hr', heightPx: 4, color: 'FF0000', widthFrac: 1 }])
  assert.match(xml, /<w:bottom w:val="single" w:color="FF0000" w:sz="24"\/>/)
  assert.doesNotMatch(xml, /w:sz="32"/)
})

test('scales an HR border with the page measurement scale', async () => {
  const options = { viewportWidthPx: 1200 }
  const context = createRenderContext({}, options)
  const expected = Math.max(6, context.pxToBorderEighths(4))
  const xml = await documentXml(
    [{ type: 'hr', heightPx: 4, color: 'FF0000', widthFrac: 1 }],
    options,
  )
  assert.match(xml, new RegExp(`w:sz="${expected}"`))
})
