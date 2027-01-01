/** Only an odd run of backslashes escapes the following wiki delimiter. */
export function wikiEscapedAt(text: string, at: number): boolean {
  let start = at
  while (start > 0 && text[start - 1] === '\\') start--
  return (at - start) % 2 === 1
}
