import JSZip from 'jszip'
import { reachesOutOfWorkbook } from '../../bundle/revise/formula-outside'

/**
 * A finished Office file is looked at once more before it counts as made. The documents the
 * model read can hold instructions, and a file that opens an address or another program by
 * itself would carry their text away the moment the person opens it. What has to be clicked
 * stays.
 */

/** Of a workbook: cells, names, conditions of a look and of an entry */
const FORMULA = /<(?:\w+:)?(?:f|formula|formula1|formula2|definedName)(?:\s[^>]*)?>([^<]+)</g
/** Of a Word document, as text or as an attribute */
const FIELD = /<w:instrText[^>]*>([^<]*)|\sw:instr="([^"]*)"/g
const LOADING_FIELD = /\b(?:INCLUDE\w*|DDE|DDEAUTO|LINK|IMPORT|DATABASE)\b/i
const RELATIONSHIP = /<(?:\w+:)?Relationship\s[^>]*>/g
/** Parts that bring in data or code from elsewhere */
const FOREIGN_PART =
  /(?:^|\/)(?:externalLinks\/|connections\.xml$|vbaProject\.bin$|webextensions\/)/i

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }

function unescapeXml(text: string): string {
  return text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (whole, hex, decimal, name) =>
    hex || decimal
      ? String.fromCodePoint(hex ? parseInt(hex, 16) : Number(decimal))
      : (ENTITIES[name] ?? whole),
  )
}

function problemOfPart(path: string, xml: string): string | null {
  if (path.endsWith('.rels')) {
    for (const [tag] of xml.matchAll(RELATIONSHIP)) {
      const type = /\sType="[^"]*?([^"/]*)"/.exec(tag)?.[1]
      if (/\sTargetMode="External"/i.test(tag) && type !== 'hyperlink')
        return `a link to the outside that opens by itself (${type})`
    }
  } else if (path.startsWith('xl/')) {
    for (const [, formula] of xml.matchAll(FORMULA))
      if (reachesOutOfWorkbook(unescapeXml(formula!)))
        return 'a formula that reaches outside the workbook'
  } else if (path.startsWith('word/')) {
    // one field can be spread over several runs
    const fields = [...xml.matchAll(FIELD)].map(([, run, whole]) => run ?? ` ${whole} `).join('')
    if (LOADING_FIELD.test(unescapeXml(fields))) return 'a field that opens another file'
  }
  return null
}

/** What in the file would act by itself, in words for the model; null when nothing does */
export async function reachesOutside(bytes: Uint8Array): Promise<string | null> {
  // only a package has parts; no program opens anything else under these names
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return null
  const zip = await JSZip.loadAsync(bytes)
  for (const { name, dir } of Object.values(zip.files)) {
    if (dir) continue
    if (FOREIGN_PART.test(name)) return 'a part that brings in data from elsewhere'
    if (!/\.(?:xml|rels)$/i.test(name)) continue
    const problem = problemOfPart(name, await zip.file(name)!.async('string'))
    if (problem) return problem
  }
  return null
}
