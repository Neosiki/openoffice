/**
 * Markdown that loads something when the document is opened or made: pictures, web pages,
 * styles and scripts. The address of a picture is a way out of the PC for what the model
 * read, a picture of this PC a way into the document. The prompt asks
 * for none of them; this is what the app holds to. A link the person has to click stays.
 */

const PICTURE = /(?<!\\)(?:\\\\)*!\[/
/** A tag with an attribute, closed or not: every address needs one. `<https://…>` is a link */
const TAG_WITH_ATTRIBUTE = /<(?![a-z][a-z\d+.-]*:[^\s<>]*>)[a-z](?:(?!\n[ \t]*\n)[^<>])*=/i
/** Their content acts, or hides what follows from one viewer and not from another */
const RAW_BLOCK = /<(?:script|style|pre|textarea)\b|<[!?]/i
/** Drawings a viewer turns into a picture */
const DRAWING = /(?:`{3,}|~{3,})\s*(?:mermaid|wavedrom)\b/i
const ADDRESS = /[\\/]{2}|\b(?:https?|file):|\bimg["']?\s*:|\burl\s*\(|@import/i

const FENCE = /^(`{3,}(?=[^`]*$)|~{3,})/
const FENCE_INSIDE = /^[\s>*+\-\d.)]+(?:`{3,}|~{3,})/
const STARTS_HTML = /^[\s>*+\-\d.)]*<[a-z/]/i
const DEFINITION = /^\s*\[[^\]]+\]:/

/**
 * The text without its fenced code, the drawings in it on their own. Viewers disagree about
 * what is code inside HTML, formulas, front matter, lists and the titles of definitions; as
 * soon as one could see less code than another, none of it counts as code.
 */
function withoutCode(markdown: string): { text: string; drawings: string[] } {
  const whole = { text: markdown, drawings: [markdown] }
  const lines = markdown.split(/\r\n|\r|\n/)
  const text: string[] = []
  const drawings: string[] = []
  let block: { fence: string; lines: string[] } | null = null
  let isUnsure = false
  let isHtml = false
  let isFrontMatter = false
  for (const [i, line] of lines.entries()) {
    if (block) {
      const end = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1]
      if (end && end[0] === block.fence[0] && end.length >= block.fence.length) {
        drawings.push(block.lines.join('\n'))
        text.push('')
        block = null
      } else block.lines.push(line)
      continue
    }
    if (/^---\s*$/.test(line)) isFrontMatter = i === 0
    if (STARTS_HTML.test(line)) isHtml = true
    else if (!line.trim()) isHtml = false
    isUnsure ||= line.split('$$').length % 2 === 0 || DEFINITION.test(line)
    if (FENCE_INSIDE.test(line)) return whole
    const fence = FENCE.exec(line)?.[1]
    if (!fence) text.push(line)
    else if (isUnsure || isHtml || isFrontMatter) return whole
    else block = { fence, lines: [line] }
  }
  return block ? whole : { text: text.join('\n'), drawings }
}

/** What loads by itself, in words for the model; null when nothing does */
export function loadsByItself(markdown: string): string | null {
  const { text, drawings } = withoutCode(markdown)
  if (PICTURE.test(text))
    return 'it holds a picture ("!["), and pictures are not available. Leave it out, or write a plain link'
  if (RAW_BLOCK.test(text) || TAG_WITH_ATTRIBUTE.test(text))
    return 'it holds HTML, which is not available: no tag with an attribute, no comment, script or style. Write it in Markdown. HTML shown as an example goes into a fenced code block that starts at the beginning of a line'
  if (drawings.some((drawing) => DRAWING.test(drawing) && ADDRESS.test(drawing)))
    return 'a drawing cannot hold an address or a picture. A drawing goes into a fenced block that starts at the beginning of a line'
  return null
}
