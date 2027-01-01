/** A list item or a footnote: the blocks inside it are indented, blank lines or not. */
const OWNER_RE = /^ {0,3}(?:(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$)|\[\^[^\]]+\]:)/
const BLOCK_RE = /^ {0,3}(?:#{1,6}(?:\s|$)|`{3,}|~{3,}|(?:[-*_][ \t]*){3,}$)/

/**
 * Tells which lines are indented code. A four-column indent cannot interrupt a
 * paragraph, and under a list item or a footnote it is their text, even after
 * a blank line. Code inside a list counts as text: a sample too many in the
 * index does less harm than a real link missing from it.
 */
export function indentedCodeFilter(): (line: string) => boolean {
  let paragraph = false
  let owned = false
  return (line) => {
    if (!line.trim()) {
      paragraph = false
      return false
    }
    if (/^(?: {4}| {0,3}\t)/.test(line)) return !paragraph && !owned
    const block = BLOCK_RE.test(line)
    if (!block && OWNER_RE.test(line)) owned = true
    // A block at the margin ends the list; a line right under its text does not.
    else if (line[0] !== ' ' && (block || !paragraph)) owned = false
    paragraph = !block
    return false
  }
}
