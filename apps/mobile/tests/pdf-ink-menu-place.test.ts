// Where the small menus of things on a page go (lasso, picture, tape).
import { describe, expect, it } from 'vitest'
import { placePageMenu } from '../src/renderer/editors/pdf/features/ink/menuPlace'

const menu = { width: 290, height: 58 }
const thing = (left: number, top: number) => ({ left, top, right: left + 60, bottom: top + 20 })

describe('placePageMenu', () => {
  it('goes over the middle of its thing, inside the page', () => {
    const page = { width: 600, height: 800 }
    const view = { from: -8, to: 608 }
    expect(placePageMenu(thing(300, 400), menu, page, view)).toEqual({
      left: 185,
      top: 334,
      above: true,
      wide: false,
    })
    expect(placePageMenu(thing(10, 400), menu, page, view).left).toBe(0)
    expect(placePageMenu(thing(530, 400), menu, page, view).left).toBe(302)
  })

  it('goes under it when the page has no room above', () => {
    const page = { width: 600, height: 800 }
    const place = placePageMenu(thing(300, 40), menu, page, { from: 0, to: 600 })
    expect(place).toMatchObject({ above: false, top: 68 })
  })

  it('stays in what is seen when it is tall', () => {
    const page = { width: 600, height: 800 }
    const tall = { width: 290, height: 380 }
    const view = { from: 0, to: 600 }
    const seen = { top: 200, bottom: 700 }
    expect(placePageMenu(thing(300, 600), tall, page, view, seen).top).toBe(212)
    expect(placePageMenu(thing(300, 420), tall, page, view, seen).top).toBe(208)
    expect(placePageMenu(thing(300, 220), tall, page, view, seen).top).toBe(248)
  })

  it('stays in sight when it is wider than one of two pages on a phone', () => {
    const page = { width: 194, height: 274 }
    // the right page begins 210 px from the left edge of a 412 px screen, the left one 8 px
    const right = placePageMenu(thing(120, 160), menu, page, { from: -210, to: 202 })
    expect(right).toMatchObject({ left: 202 - 290 - 8, wide: true })
    const left = placePageMenu(thing(10, 160), menu, page, { from: -8, to: 404 })
    expect(left).toMatchObject({ left: 0, wide: true })
  })
})
