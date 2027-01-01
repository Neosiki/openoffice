/**
 * The promise a person relies on: whatever they wrote while an AI worked on the document is
 * there afterwards, word for word, and no change of the AI goes missing without a word.
 */
import { expect, it, vi } from 'vitest'
import type { Change } from '../src/main/projects/bundle/revise/types'
import { revise } from '../src/main/projects/bundle/revise/revise'
import { blocksOf, wordFile, type Block } from './helpers/bundle-revise'

const lineFormats = vi.hoisted(() => new Map())
vi.mock('../src/main/projects/bundle/files/lines', () => ({ LINE_FORMATS: lineFormats }))
const { FAKE_LINES } = await import('./helpers/bundle-revise')
lineFormats.set('docx', FAKE_LINES)

/** A text that knows where it comes from: a line of the first version, or the person */
interface Text {
  text: string
  /** Its index among the lines of the first version; absent for what the person wrote */
  base?: number
}
type Part = Text | Text[][]

/** The same numbers for the same seed */
function dice(seed: number) {
  let state = seed + 1
  return (sides: number) => (state = (state * 48271) % 2147483647) % sides
}
type Dice = ReturnType<typeof dice>

const COMMON = ['없음', '-', '0', '해당 없음', '10,000원', '추후 안내']
const WORDS = ['점심', '회의', '장소', '시민회관', '3월', '13일', '예산', '확인', '참가', '안내']

function sentence(roll: Dice): string {
  if (roll(3) === 0) return COMMON[roll(COMMON.length)]!
  return Array.from({ length: 1 + roll(6) }, () => WORDS[roll(WORDS.length)]!).join(' ')
}

function firstVersion(roll: Dice): Part[] {
  return Array.from({ length: 4 + roll(14) }, (): Part => {
    if (roll(4) > 0) return { text: sentence(roll) }
    const columns = 1 + roll(3)
    return Array.from({ length: 3 + roll(4) }, () =>
      Array.from({ length: columns }, () => ({ text: roll(5) === 0 ? '' : sentence(roll) })),
    )
  })
}

const isTable = (part: Part): part is Text[][] => Array.isArray(part)
/** As the view counts them: an empty paragraph has no line, an empty cell has one */
const linesOf = (parts: readonly Part[]): Text[] =>
  parts.flatMap((part) => (isTable(part) ? part.flat() : [part]))
const blocks = (parts: readonly Part[]): Block[] =>
  parts.map((part) => (isTable(part) ? part.map((row) => row.map(({ text }) => text)) : part.text))

/** What a person does: writes over a text, adds one, takes one away */
function asEdited(parts: readonly Part[], roll: Dice, most: number): Part[] {
  let count = 0
  const own = (): Text => ({ text: `사람 ${count++} ${WORDS[roll(WORDS.length)]}` })
  const often = 1 + roll(most)
  const edited = <T>(list: readonly T[], change: (one: T) => T, make: () => T): T[] =>
    list.flatMap((one) => {
      const what = roll(often * 4)
      if (what === 0) return list.length > 1 ? [] : [one]
      if (what === 1) return [one, make()]
      if (what === 2) return [make(), one]
      return [change(one)]
    })
  const overwritten = (one: Text): Text =>
    roll(often * 2) === 0
      ? { ...own(), text: `${own().text} ${roll(2) ? one.text : ''}`.trim() }
      : one
  return edited<Part>(
    parts,
    (part) => {
      if (!isTable(part)) return overwritten(part)
      const width = part[0]!.length
      return edited(
        part,
        (row) => row.map(overwritten),
        () => Array.from({ length: width }, own),
      )
    },
    own,
  )
}

interface Asked {
  change: Change
  kind: 'text' | 'remove' | 'add' | 'row' | 'remove-row'
  /** The lines of the first version it is about */
  lines: number[]
  text: string
}

function asked(parts: readonly Part[], roll: Dice): Asked[] {
  const out: Asked[] = []
  let line = 0
  const often = 1 + roll(5)
  const name = () => `AI${out.length}`
  for (const part of parts) {
    if (!isTable(part)) {
      const at = ++line
      const own = [at - 1]
      const what = roll(often * 4)
      if (what === 0) out.push({ change: { remove: at }, kind: 'remove', lines: own, text: '' })
      if (what === 1 || what === 2) {
        const text = `${name()} ${roll(2) ? part.text : sentence(roll)}`
        out.push({ change: { at, text }, kind: 'text', lines: own, text })
      }
      if (what === 2 || what === 3) {
        const text = `${name()} 더함`
        out.push({ change: { after: at, add: [text] }, kind: 'add', lines: own, text })
      }
      continue
    }
    const removed = roll(3) === 0 ? roll(part.length) : -1
    part.forEach((row, n) => {
      const own = row.map((_cell, column) => line + column)
      row.forEach((cell) => {
        const at = ++line
        if (n === removed || roll(often * 3) > 0) return
        const text = `${name()} ${cell.text}`.trim()
        out.push({ change: { at, text }, kind: 'text', lines: [at - 1], text })
      })
      if (n === removed) {
        out.push({ change: { removeRow: own[0]! + 1 }, kind: 'remove-row', lines: own, text: '' })
      } else if (roll(often * 6) === 0) {
        const text = `${name()} 줄`
        out.push({
          change: { rowAfter: own[0]! + 1, cells: [text] },
          kind: 'row',
          lines: own,
          text,
        })
      }
    })
  }
  return out
}

/**
 * Whether the result is the file as the person left it, with nothing but changes the AI asked
 * for, each at the very line it was asked for. Where that cannot be, how far it is that.
 */
function firstWrong(now: readonly Text[], after: readonly string[], ai: readonly Asked[]) {
  const removed = new Set(ai.flatMap(({ text, lines }) => (text === '' ? lines : [])))
  const byText = new Map(ai.filter(({ text }) => text !== '').map((one) => [one.text, one]))
  let furthest = 0
  const seen = new Set<string>()
  const open: [line: number, next: number][] = [[0, 0]]
  for (let one = open.pop(); one; one = open.pop()) {
    const [line, next] = one
    if (seen.has(one.join())) continue
    seen.add(one.join())
    if (line === now.length && next === after.length) return null
    furthest = Math.max(furthest, line)
    const by = byText.get(after[next] ?? '')
    if (by?.kind === 'add') open.push([line, next + 1])
    // the other cells of a new row are empty
    if (by?.kind === 'row') open.push([line, next + by.lines.length])
    if (line === now.length) continue
    const { text, base } = now[line]!
    // which of two rows without any text went makes no difference to anybody
    const isBlank = text === '' && removed.size > 0
    if (base !== undefined && (isBlank || removed.has(base))) open.push([line + 1, next])
    if (by?.kind === 'text' && by.lines[0] === base) open.push([line + 1, next + 1])
    if (after[next] === text) open.push([line + 1, next + 1])
  }
  return now[furthest] ?? { text: 'the end' }
}

/**
 * With many thousand of them a few files turn up in which one of two equal lines went and
 * everything around them speaks for the wrong one. Nothing is lost then, but `firstWrong` tells.
 */
const SEEDS = 250

it.each([1, 3, 8])(
  'no text of the person is lost, and no change goes missing (%i)',
  async (most) => {
    let [made, left] = [0, 0]
    for (let seed = 0; seed < SEEDS; seed++) {
      const roll = dice(seed * 1000 + most)
      const first = firstVersion(roll)
      linesOf(first).forEach((line, n) => (line.base = n))
      const now = asEdited(first, roll, most)
      const ai = asked(first, roll)
      const [base, file] = [wordFile(blocks(first)), wordFile(blocks(now))]
      const result = await revise({
        ext: 'docx',
        base,
        now: file,
        changes: ai.map(({ change }) => change),
      })
      const told = `seed ${seed}: ${JSON.stringify([blocks(first), blocks(now), ai.map(({ change }) => change), { ...result, after: null }])}`
      if (result.status !== 'ok' && result.status !== 'nothing') throw new Error(told)
      const after = result.status === 'ok' ? blocksOf(result.after) : blocks(now)
      const texts = after.flatMap((block) => (typeof block === 'string' ? [block] : block.flat()))
      const wrong = firstWrong(linesOf(now), texts, ai)
      if (wrong) throw new Error(`${JSON.stringify(wrong)}\n${told}`)
      const shown = result.status === 'ok' ? result.made : []
      const stillThere = new Set(linesOf(now).map((line) => line.base))
      for (const { kind, text, lines } of ai) {
        if (text === '') {
          const isTold =
            shown.some(({ now: to }) => to === '') ||
            result.left.some(({ wanted }) => wanted === '')
          if (lines.every((line) => stillThere.has(line))) expect(isTold, told).toBe(true)
          continue
        }
        // of several changed words of a line the first is the mark of this test
        const isMade = shown.some(({ now: to }) => to.split(' ')[0] === text.split(' ')[0])
        const isLeft = result.left.some(({ wanted }) => wanted === text)
        expect(Number(isMade) + Number(isLeft), `${kind} ${text}\n${told}`).toBe(1)
      }
      made += shown.length
      left += result.left.length
    }
    // both happen a lot, or the test says nothing
    expect(made).toBeGreaterThan(200)
    expect(left).toBeGreaterThan(50)
  },
)
