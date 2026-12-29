import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { FontMetricsProvider } from '../src/index'
import { DECKS, fingerprint } from './ppt-parity/decks'
import {
  bundledMetrics,
  CHECKS,
  differences,
  layOut,
  type Expected,
  type Gaps,
} from './ppt-parity/compare'

/**
 * Compares our text layout with what PowerPoint really does (expected.json, measured once on a
 * PC with PowerPoint). Boxes that still differ are listed in known-gaps.json, and the list only
 * shrinks: a box that starts to differ fails, and so does a listed box that now matches.
 *
 * After a change that brings us closer: UPDATE_PPT_PARITY=1 npx vitest run tests/ppt-parity.test.ts
 */
const dir = join(dirname(fileURLToPath(import.meta.url)), 'ppt-parity')
const read = <T>(name: string): T => JSON.parse(readFileSync(join(dir, name), 'utf8')) as T
const expected = read<Expected>('expected.json')
const update = process.env.UPDATE_PPT_PARITY === '1'
const known = update ? {} : read<Record<string, Partial<Gaps>>>('known-gaps.json')

describe('text layout against PowerPoint', () => {
  const found: Record<string, Partial<Gaps>> = {}

  for (const deck of DECKS) {
    it(deck.id, async () => {
      const answers = expected.decks[deck.id]
      expect(answers?.fingerprint, 'the case changed: measure it in PowerPoint again').toBe(
        fingerprint(deck),
      )
      const gaps = differences(answers!.boxes, await layOut(deck, bundledMetrics()))
      found[deck.id] = Object.fromEntries(
        CHECKS.filter((c) => gaps[c].length).map((c) => [c, gaps[c]]),
      )
      if (!update) expect(found[deck.id]).toEqual(known[deck.id] ?? {})
    })
  }

  it('notices a layout that breaks lines elsewhere', async () => {
    const deck = DECKS.find((d) => d.id === 'english-words')!
    const real = bundledMetrics()
    const wide: FontMetricsProvider = {
      metrics: (s) => real.metrics(s),
      measure: (t, s) => real.measure(t, s) * 1.03,
    }
    const boxes = expected.decks[deck.id]!.boxes
    const before = differences(boxes, await layOut(deck, real)).lines
    const after = differences(boxes, await layOut(deck, wide)).lines
    expect(after.length).toBeGreaterThan(before.length)
  })

  if (update) {
    it('writes known-gaps.json', () => {
      writeFileSync(join(dir, 'known-gaps.json'), JSON.stringify(found, null, 2) + '\n')
      const boxes = DECKS.reduce((n, d) => n + Object.keys(expected.decks[d.id]!.boxes).length, 0)
      const lines = Object.values(found).reduce((n, g) => n + (g.lines?.length ?? 0), 0)
      console.log(`lines match in ${boxes - lines} of ${boxes} boxes`)
    })
  }
})
