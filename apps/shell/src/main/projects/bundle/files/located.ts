/** Text in which some characters are written in another way, with where each one stands */

export interface LocatedText {
  text: string
  /** for a position in the text the one in the source */
  at(position: number): number
}

/**
 * What a stretch of source reads as. `special` (a global pattern) finds what is not a
 * plain character, and `read` tells what stands at such a place and how long it is written.
 */
export function located(
  raw: string,
  special: RegExp,
  read: (raw: string, at: number) => { length: number; text: string },
): LocatedText {
  special.lastIndex = 0
  let found = special.exec(raw)
  if (!found) return { text: raw, at: (position) => position }
  /** where the source and the text go on side by side again */
  const steps: { read: number; raw: number }[] = [{ read: 0, raw: 0 }]
  const chunks: string[] = []
  let at = 0
  let length = 0
  while (found) {
    const { index } = found
    const char = read(raw, index)
    chunks.push(raw.slice(at, index), char.text)
    length += index - at
    // the second half of a character of two begins where the first does
    for (let half = 0; half < char.text.length; half++) steps.push({ read: length++, raw: index })
    at = index + char.length
    steps.push({ read: length, raw: at })
    special.lastIndex = at
    found = special.exec(raw)
  }
  chunks.push(raw.slice(at))
  return {
    text: chunks.join(''),
    at: (position) => {
      let low = 0
      let high = steps.length - 1
      while (low < high) {
        const middle = (low + high + 1) >> 1
        if (steps[middle]!.read <= position) low = middle
        else high = middle - 1
      }
      const step = steps[low]!
      return step.raw + position - step.read
    },
  }
}
