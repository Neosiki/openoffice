/** Where a long sentence may be cut, the best places first: after a sentence, a clause, a word. */
const CUTS = [/^(?:[。！？…\n]|[.!?]\s)/u, /^(?:[，、；：]|[,;:]\s)/u, /^\s/u]

/** What belongs to the character before it: a mark, a joined emoji, the second half of a pair. */
const JOINED = /\p{M}|\u200d|[\udc00-\udfff]/u

/**
 * The end of the piece that begins at `from` and has at most `most` UTF-16 units. Pieces follow one
 * another without a gap, so that a place in a piece is a place in the sentence.
 */
export function pieceEnd(text: string, from: number, most: number): number {
  const last = from + most
  if (text.length <= last) return text.length
  for (const cut of CUTS) {
    // Not in the first half: that would leave more pieces than needed.
    for (let end = last; end > from + most / 2; end--) {
      if (cut.test(text.slice(end - 1, end + 1))) return end
    }
  }
  let end = last
  while (end > from + 1 && JOINED.test(text[end])) end--
  return end
}
