/** PowerPoint for Windows draws a table and a chart upright, whatever angle their frame has in the file. */
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { addChart, addTable, createBlankPptx, openPptx, savePptx } from '../src/index'

it('takes no angle from the frame of a table or a chart, and leaves it in the file', async () => {
  const opened = await openPptx(await createBlankPptx())
  const offset = { x: 914400, y: 914400, cx: 3657600, cy: 1828800 }
  addTable(opened, 0, { rows: 2, cols: 2, offset })
  addChart(opened, 0, {
    kind: 'column',
    offset,
    categories: ['a', 'b'],
    series: [{ name: 's', values: [1, 2] }],
  } as never)
  const zip = await JSZip.loadAsync(await savePptx(opened))
  const path = 'ppt/slides/slide1.xml'
  const turned = (await zip.file(path)!.async('string')).replaceAll(
    '<p:xfrm>',
    '<p:xfrm rot="1800000">',
  )
  expect(turned.split('rot="1800000"')).toHaveLength(3)
  zip.file(path, turned)

  const again = await openPptx(await zip.generateAsync({ type: 'uint8array' }))
  const { elements } = again.deck.slides[0]!
  expect(elements.map((el) => [el.type, el.transform.rot])).toEqual([
    ['table', 0],
    ['chart', 0],
  ])
  const kept = await JSZip.loadAsync(await savePptx(again))
  expect(await kept.file(path)!.async('string')).toBe(turned)
})
