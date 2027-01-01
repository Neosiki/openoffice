/**
 * Random workbooks, random changes by an AI and random ones by a person meanwhile: what the
 * person wrote is in the result as it is, no other constant differs, and every change is told.
 */
import { expect, it } from 'vitest'
import type { Change } from '../src/main/projects/bundle/revise/types'
import { workbook, type Cell } from './helpers/bundle-reader'
import { changeSheets, held } from './helpers/bundle-sheet-command'

const SEEDS = 300
const COLUMNS = ['A', 'B', 'C', 'D', 'E']

/** Mulberry32 */
function randomOf(seed: number) {
  let state = seed
  const next = () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
  const below = (n: number) => Math.floor(next() * n)
  return {
    below,
    one: <T>(list: readonly T[]): T => list[below(list.length)]!,
    chance: (p: number) => next() < p,
  }
}
type Random = ReturnType<typeof randomOf>
type Sheet = Record<string, Cell>

const addressesOf = (rows: number) =>
  Array.from({ length: rows }, (_, n) => COLUMNS.map((column) => `${column}${n + 1}`)).flat()

function sheetOf({ below, one, chance }: Random, rows: number): Sheet {
  const out: Sheet = {}
  for (const address of addressesOf(rows)) {
    const row = Number(address.slice(1))
    if (chance(0.25)) continue
    // few different values, so that many cells read the same
    if (row > 1 && address.startsWith('D')) out[address] = { formula: `B${row}+C${row}`, result: 0 }
    else out[address] = 'BC'.includes(address[0]!) && row > 1 ? below(4) : one(['가', '나', '다'])
  }
  out[`D${rows + 1}`] = { formula: `SUM(D2:D${rows})`, result: 0 }
  return out
}

const inOrder = (sheet: Sheet): Sheet =>
  Object.fromEntries(
    Object.entries(sheet).sort(
      ([a], [b]) => Number(a.slice(1)) - Number(b.slice(1)) || a.localeCompare(b),
    ),
  )

const constantsOf = (cells: Record<string, string>) =>
  Object.entries(cells).filter(([, text]) => !text.startsWith('='))

it('nothing of the person is lost, and nothing else changes', async () => {
  let [ok, left, moved] = [0, 0, 0]
  for (let seed = 0; seed < SEEDS; seed++) {
    const random = randomOf(seed)
    const { below, one, chance } = random
    const rows = 4 + below(8)
    const sheets = { 하나: sheetOf(random, rows), 둘: sheetOf(random, rows) }
    const base = workbook(sheets)

    const touched: Record<string, Set<string>> = { 하나: new Set(), 둘: new Set() }
    const mine = structuredClone(sheets)
    const names = ['하나', '둘'] as const
    for (let n = below(4); n > 0; n--) {
      const [name, address] = [one(names), one(addressesOf(rows))]
      if (chance(0.3)) delete mine[name][address]
      else mine[name][address] = `사람 ${n}`
      touched[name]!.add(address)
    }
    const now = workbook({ 하나: inOrder(mine.하나), 둘: inOrder(mine.둘) })

    const changes: Change[] = []
    const moves = chance(0.5) ? one(names) : null
    const asked = moves && chance(0.5) ? 2 + below(rows - 2) : 0
    for (let n = 1 + below(5); n > 0; n--) {
      const [sheet, cell] = [
        one(names),
        one(addressesOf(rows).filter((one) => !one.startsWith('D'))),
      ]
      if (sheet === moves && Number(cell.slice(1)) === asked) continue
      changes.push({ sheet, cell, value: chance(0.2) ? null : `기계 ${n}` })
    }
    const after = 1 + below(rows)
    if (moves) {
      changes.push({ sheet: moves, rowsAfter: after, count: 1, cells: [{ A: '새 줄', B: 1 }] })
      if (asked) changes.push({ sheet: moves, removeRows: [asked, asked] })
    }

    const result = await changeSheets(base, changes, { now })
    const where = `seed ${seed}`
    if (result.status === 'invalid') {
      // a total over one row that goes, or a text in a sum: the AI would ask for something else
      expect(result.why.length, where).toBeGreaterThan(0)
      continue
    }
    if (result.status === 'nothing') continue
    if (result.status !== 'ok') throw new Error(`${where}: ${JSON.stringify(result)}`)
    ok++
    left += result.left.length

    const [before, then] = [held(now), held(result.after)]
    for (const name of names) {
      const isMoved = result.made.some(
        (made) => made.where.sheet === name && made.where.cell!.includes(':'),
      )
      if (isMoved) moved++
      if (isMoved)
        expect(
          [...touched[name]!].filter((cell) => before[name]![cell] !== held(base)[name]![cell]),
          where,
        ).toEqual([])
      // rows that a formula of the file reads stay, and that is told as left
      const ranges = result.made.filter(
        (made) => made.where.sheet === name && made.where.cell!.includes(':'),
      )
      const isAdded = ranges.some((made) => made.now !== '')
      const gone = ranges.some((made) => made.now === '') ? asked : 0
      const rowNow = (row: number) =>
        !isMoved
          ? row
          : row === gone
            ? 0
            : row + (isAdded && row > after ? 1 : 0) - (gone && row > gone ? 1 : 0)
      const wanted = new Map(
        constantsOf(before[name]!).flatMap(([address, text]) => {
          const row = rowNow(Number(address.slice(1)))
          return row ? [[`${address[0]}${row}`, text] as const] : []
        }),
      )
      const own = result.made.filter(
        (made) => made.where.sheet === name && !made.where.cell!.includes(':'),
      )
      for (const { where: place, was, now: text } of own) {
        if (then[name]![place.cell!]?.startsWith('=')) continue
        expect(wanted.get(place.cell!) ?? '', where).toBe(was)
        if (text === '') wanted.delete(place.cell!)
        else wanted.set(place.cell!, text)
      }
      if (isAdded) {
        const row = after + 1 - (gone && gone <= after ? 1 : 0)
        wanted.set(`A${row}`, '새 줄').set(`B${row}`, '1')
      }
      expect(Object.fromEntries(constantsOf(then[name]!)), where).toEqual(
        Object.fromEntries(wanted),
      )
    }
  }
  // the numbers say that the test sees what it is for
  expect(ok).toBeGreaterThan(SEEDS / 3)
  expect(left).toBeGreaterThan(20)
  expect(moved).toBeGreaterThan(20)
}, 180_000)
