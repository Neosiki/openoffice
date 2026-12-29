/**
 * Korean PDFs without a font file: a font whose letters are boxes (Type 3), Hangul one em wide and
 * the rest half. PDFium reads the text from its ToUnicode map and the places from the boxes, which
 * is all the analysis looks at.
 */

/** A story of the tests' own, long enough for a page to show how it breaks its lines */
export const STORY =
  '오래된 우물 옆에는 감나무 한 그루가 서 있었다. 할머니는 해마다 가을이 되면 붉게 익은 감을 따서 ' +
  '이웃에게 나누어 주었고, 아이들은 떨어진 나뭇잎을 모아 책갈피를 만들었다. 그해 여름에는 비가 거의 ' +
  '내리지 않아서 우물이 바닥을 드러냈다. 마을 사람들은 밤마다 모여 걱정스러운 얼굴로 하늘을 바라보며 ' +
  '이야기를 주고받았다. 어느 날 새벽에 할머니는 마지막 남은 물을 감나무에 부어 주었다. 사람들이 까닭을 ' +
  '묻자 할머니는 웃으면서 나무가 살아야 그늘이 생기고 그늘이 있어야 사람이 쉰다고 대답했다. 며칠 뒤에 ' +
  '기다리던 비가 내렸고 우물에는 다시 맑은 물이 차올랐다. 감나무는 그해 가을에도 가지가 휘어질 만큼 ' +
  '많은 열매를 맺었다.'

const width = (ch: string): number => (/[\uac00-\ud7a3]/.test(ch) ? 1 : 0.5)

/** `text` in lines of at most `em` ems, broken between words or after any syllable */
export function setLines(text: string, em: number, how: 'words' | 'anywhere'): string[] {
  const lines: string[] = []
  let line = ''
  const room = (piece: string) => [...(line + piece)].reduce((w, ch) => w + width(ch), 0) <= em
  const pieces =
    how === 'words' ? text.split(/(?<= )/) : text.split(/(?<=[\uac00-\ud7a3 ])(?=[\uac00-\ud7a3])/)
  for (const piece of pieces) {
    if (!room(piece.trimEnd())) {
      lines.push(line.trimEnd())
      line = ''
    }
    line += piece
  }
  return [...lines, line.trimEnd()]
}

/** The first line from `from` on that ends within a word of `text`, whose lines these are */
export function cutAt(lines: readonly string[], text: string, from: number): number {
  let at = 0
  return lines.findIndex((line, i) => {
    at = text.indexOf(line, at) + line.length
    return i >= from && at < text.length && text[at] !== ' '
  })
}

const hex = (n: number, digits: number): string => n.toString(16).padStart(digits, '0')

/**
 * One page for each list of lines, set 10 pt high and 13 pt apart from the top left; more lists on
 * a page are columns, 23 em wide.
 */
export async function buildKoreanPdf(
  pages: readonly (readonly string[] | readonly (readonly string[])[])[],
  { top = 740 } = {},
): Promise<Uint8Array> {
  const { PDFDocument, PDFName } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  const { context } = doc
  const letters = [...new Set(pages.flat(2).join(''))]
  if (letters.length > 256) throw new Error('a font of this kind has 256 letters at most')
  const drawn = letters.map((ch) => {
    const em = width(ch) * 1000
    const shape = ch === ' ' ? '' : `60 -100 ${em - 120} 900 re f`
    return context.register(context.stream(`${em} 0 60 -100 ${em - 60} 800 d1 ${shape}`))
  })
  const names = letters.map((_, code) => `g${code}`)
  const toUnicode = [
    '/CIDInit /ProcSet findresource begin 12 dict begin begincmap',
    '/CMapName /Letters def /CMapType 2 def',
    '1 begincodespacerange <00> <FF> endcodespacerange',
    ...letters.map(
      (ch, code) => `1 beginbfchar <${hex(code, 2)}> <${hex(ch.charCodeAt(0), 4)}> endbfchar`,
    ),
    'endcmap end end',
  ].join('\n')
  const font = context.register(
    context.obj({
      Type: 'Font',
      Subtype: 'Type3',
      FontBBox: [0, -200, 1000, 900],
      FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
      Resources: {},
      FirstChar: 0,
      LastChar: letters.length - 1,
      Widths: letters.map((ch) => width(ch) * 1000),
      CharProcs: Object.fromEntries(names.map((name, code) => [name, drawn[code]!])),
      Encoding: { Type: 'Encoding', Differences: [0, ...names.map((name) => PDFName.of(name))] },
      ToUnicode: context.register(context.stream(toUnicode)),
    }),
  )
  for (const lines of pages) {
    const page = doc.addPage([595, 842])
    const columns = lines.map((line) => (typeof line === 'string' ? [line] : line))
    const inOne = lines.every((line) => typeof line === 'string')
    const placed = columns.flatMap((column, c) =>
      column.map((line, i) => ({ line, x: inOne ? 60 : 60 + c * 250, i: inOne ? c : i })),
    )
    const shown = placed.map(({ line, x, i }) => {
      const codes = [...line].map((ch) => hex(letters.indexOf(ch), 2)).join('')
      return `1 0 0 1 ${x} ${top - i * 13} Tm <${codes}> Tj`
    })
    page.node.set(PDFName.of('Resources'), context.obj({ Font: { F1: font } }))
    page.node.set(
      PDFName.of('Contents'),
      context.register(context.stream(`BT /F1 10 Tf\n${shown.join('\n')}\nET`)),
    )
  }
  return doc.save()
}
