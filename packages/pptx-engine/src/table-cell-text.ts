const TX_BODY = /<a:txBody(\s[^>]*)?>([\s\S]*?)<\/a:txBody>/

const last = (xml: string, re: RegExp): RegExpMatchArray | undefined => [...xml.matchAll(re)].pop()

/**
 * The text body of a cell that goes on where the text of this one ends, with nothing in it yet:
 * the settings of the last paragraph and the format of its mark, or of its last letters when the
 * mark says nothing. PowerPoint gives that to every cell it adds.
 */
function emptiedText(tc: string): string {
  const [, attrs = '', body = ''] = TX_BODY.exec(tc) ?? []
  const head = /^([\s\S]*?)(?=<a:p[\s>/])/.exec(body)?.[1] || '<a:bodyPr/><a:lstStyle/>'
  const p = last(body, /<a:p(?:\s[^>]*)?>([\s\S]*?)<\/a:p>|<a:p(?:\s[^>]*)?\/>/g)?.[1] ?? ''
  const pPr = /^\s*(<a:pPr\b[^>]*?(?:\/>|>[\s\S]*?<\/a:pPr>))/.exec(p)?.[1] ?? ''
  const mark = /<a:endParaRPr\b[^>]*?(?:\/>|>[\s\S]*?<\/a:endParaRPr>)/.exec(p)?.[0]
  const run = last(p, /<a:(r|br|fld)\b[^>]*>[\s\S]*?<\/a:\1>/g)?.[0]
  const format = /<a:rPr\b([^>]*?)(?:\/>|>([\s\S]*?)<\/a:rPr>)/.exec(run ?? '')
  // a link belongs to the letters it is on
  const inner = (format?.[2] ?? '').replace(
    /<a:hlink(?:Click|MouseOver)\b[^>]*?(?:\/>|>[\s\S]*?<\/a:hlink(?:Click|MouseOver)>)/g,
    '',
  )
  const end =
    mark ??
    (format
      ? inner
        ? `<a:endParaRPr${format[1]}>${inner}</a:endParaRPr>`
        : `<a:endParaRPr${format[1]}/>`
      : '')
  return `<a:txBody${attrs}>${head}${pPr || end ? `<a:p>${pPr}${end}</a:p>` : '<a:p/>'}</a:txBody>`
}

/** The cell with that for its text. */
export const emptiedCell = (tc: string): string => tc.replace(TX_BODY, () => emptiedText(tc))
