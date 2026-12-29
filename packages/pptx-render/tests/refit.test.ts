import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { openPptx, type TextElement } from '@genoffice/pptx-engine'
import { emuToPx, makeViewport, refitText } from '../src/index'
import { buildDeck, fingerprint, REFITS } from './ppt-parity/decks'
import { bundledMetrics } from './ppt-parity/compare'

/**
 * What an edit does to a box that shrinks its text or follows it, against PowerPoint for Windows
 * (ppt-parity/refits.json; tools/slides-parity measures it again).
 */
const measured = JSON.parse(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'ppt-parity', 'refits.json'), 'utf8'),
) as { fingerprint: string; boxes: Record<string, number[]> }

const { deck } = await openPptx(await buildDeck(REFITS))
const vp = makeViewport(deck.size, 1280)
const metrics = bundledMetrics()
const boxes = new Map(
  deck.slides.map((s) => [s.elements[0]!.name!, s.elements[0] as TextElement] as const),
)

function refit(el: TextElement, scale = 1) {
  const { cx, cy } = el.transform.offset
  const box = { w: emuToPx(cx, vp.scale) * scale, h: emuToPx(cy, vp.scale) * scale }
  return refitText(el, { box, metrics, vp })
}

describe('a box whose text was edited, against PowerPoint', () => {
  it('is measured on these very boxes', () => {
    expect(measured.fingerprint, 'the case changed: measure it in PowerPoint again').toBe(
      fingerprint(REFITS),
    )
  })

  it('takes the first ratio at which its text fits', () => {
    const wrong: string[] = []
    for (const [name, want] of Object.entries(measured.boxes)) {
      if (!name.startsWith('shrink')) continue
      const el = boxes.get(name)!
      const shrink = refit(el)?.shrink ?? {
        fontScale: el.text!.fontScale ?? 1,
        lnSpcReduction: el.text!.lnSpcReduction ?? 0,
      }
      const got = [shrink.fontScale * 100, shrink.lnSpcReduction * 100].map((v) => +v.toFixed(1))
      if (got.join() !== want.join()) wrong.push(`${name}: ${got.join('/')}, not ${want.join('/')}`)
    }
    expect(wrong).toEqual([])
  })

  it('grows to the same size, away from the side its text is held to', () => {
    for (const [name, want] of Object.entries(measured.boxes)) {
      if (!name.startsWith('grow')) continue
      const { x, y, cx, cy } = refit(boxes.get(name)!)!.offset!
      ;[x, y, cx, cy].forEach((v, i) =>
        expect(Math.abs(v / 12700 - want[i]!), `${name}, ${'xywh'[i]}`).toBeLessThan(0.03),
      )
    }
  })

  it('leaves a box that is right as it is', () => {
    const el = structuredClone(boxes.get('grow | anchor ctr')!)
    el.transform.offset = refit(el)!.offset!
    expect(refit(el)).toBeNull()
    el.text!.autofit = 'none'
    el.transform.offset.cy *= 3
    expect(refit(el)).toBeNull()
  })

  it('writes the size of a member of a scaled group in the units of the group', () => {
    const el = boxes.get('grow | anchor t')!
    const alone = refit(el)!.offset!
    // drawn twice as large, the box holds twice the text per line and needs half its own height
    const scaled = refit(el, 2)!.offset!
    expect(scaled.cx).toBe(alone.cx)
    expect(scaled.cy).toBeLessThan(alone.cy / 2)
  })
})
