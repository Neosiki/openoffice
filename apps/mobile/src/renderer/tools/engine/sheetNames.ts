/**
 * The names of an Excel file's sheets when it holds some pages of a PDF only.
 * pdf2docx puts a table that goes on over several pages into one sheet, and
 * names it from the first page to the last: pages 1 and 3 as "Pages 1-3".
 */
import JSZip from 'jszip'

/** the most letters Excel takes */
const MAX_NAME = 31

/** [1, 2, 4] as "Pages 1-2, 4"; `pages`: two or more, in order */
export function sheetNameOf(pages: readonly number[]): string {
  const runs: [number, number][] = []
  for (const page of pages) {
    const run = runs.at(-1)
    if (run && page === run[1] + 1) run[1] = page
    else runs.push([page, page])
  }
  const all = runs.map(([from, to]) => (from === to ? `${from}` : `${from}-${to}`))
  for (let n = all.length; ; n--) {
    const name = `Pages ${all.slice(0, n).join(', ')}${n < all.length ? ' …' : ''}`
    if (name.length <= MAX_NAME || n === 1) return name
  }
}

/** `sheets`: the pages (1-based, of the PDF) on each sheet, in order. The file as it is when all names are right. */
export async function nameSheets(
  xlsx: Uint8Array,
  sheets: readonly (readonly number[])[],
): Promise<Uint8Array> {
  const gaps = sheets.filter((pages) => pages.at(-1)! - pages[0]! >= pages.length)
  if (gaps.length === 0) return xlsx
  const zip = await JSZip.loadAsync(xlsx)
  const part = 'xl/workbook.xml'
  let xml = await zip.file(part)!.async('string')
  for (const pages of gaps) {
    xml = xml.replace(
      `<sheet name="Pages ${pages[0]}-${pages.at(-1)}"`,
      `<sheet name="${sheetNameOf(pages)}"`,
    )
  }
  zip.file(part, xml)
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}
