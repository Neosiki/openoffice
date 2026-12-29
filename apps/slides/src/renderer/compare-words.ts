/** Two texts as one, with the words that went and the words that came (Review > Compare). */

export interface WordPiece {
  text: string
  /** in the first only, in the second only, or in both */
  in: 'mine' | 'other' | 'both'
}

/** More words than this on a side are shown as one change: the table below grows with their product */
const MOST = 1500

const wordsOf = (text: string): string[] =>
  text.match(/\s+|[\p{L}\p{N}\p{M}]+|[^\s\p{L}\p{N}\p{M}]/gu) ?? []

export function compareWords(mine: string, other: string): WordPiece[] {
  // a Mac may write Hangul and accents in their parts: the same words all the same
  const [a, b] = [wordsOf(mine.normalize('NFC')), wordsOf(other.normalize('NFC'))]
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  let tail = 0
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++
  const [x, y] = [a.slice(head, a.length - tail), b.slice(head, b.length - tail)]
  const out: WordPiece[] = []
  const add = (where: WordPiece['in'], text: string): void => {
    if (!text) return
    const last = out[out.length - 1]
    if (last?.in === where) last.text += text
    else out.push({ in: where, text })
  }
  add('both', a.slice(0, head).join(''))
  if (x.length > MOST || y.length > MOST) {
    add('mine', x.join(''))
    add('other', y.join(''))
  } else {
    // how many words the rests from i and j on have in common
    const width = y.length + 1
    const common = new Uint16Array((x.length + 1) * width)
    for (let i = x.length - 1; i >= 0; i--)
      for (let j = y.length - 1; j >= 0; j--)
        common[i * width + j] =
          x[i] === y[j]
            ? common[(i + 1) * width + j + 1]! + 1
            : Math.max(common[(i + 1) * width + j]!, common[i * width + j + 1]!)
    let [i, j] = [0, 0]
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) {
        add('both', x[i]!)
        i++
        j++
      } else if (
        j >= y.length ||
        (i < x.length && common[(i + 1) * width + j]! >= common[i * width + j + 1]!)
      )
        add('mine', x[i++]!)
      else add('other', y[j++]!)
    }
  }
  add('both', a.slice(a.length - tail).join(''))
  return settle(out)
}

/** A space alone between two changes reads as part of them */
function settle(pieces: WordPiece[]): WordPiece[] {
  const out: WordPiece[] = []
  let gone = ''
  let came = ''
  const flush = (): void => {
    if (gone) out.push({ in: 'mine', text: gone })
    if (came) out.push({ in: 'other', text: came })
    gone = came = ''
  }
  pieces.forEach((p, i) => {
    if (p.in === 'mine') gone += p.text
    else if (p.in === 'other') came += p.text
    else if ((gone || came) && /^[^\S\n]+$/.test(p.text) && i < pieces.length - 1) {
      gone += p.text
      came += p.text
    } else {
      flush()
      out.push(p)
    }
  })
  flush()
  return out
}
