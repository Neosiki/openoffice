import { describe, expect, it } from 'vitest'
import { FIT_HIDDEN, fitGallery } from '../src/renderer/components/gallery-fit'

/// jsdom lays nothing out: a card is 40 wide, and `room` is what the ribbon leaves the cards.
function gallery(count: number, least: number, active = -1) {
  const el = document.createElement('div')
  el.setAttribute('data-fit-gallery', String(least))
  for (let i = 0; i < count; i++) {
    const card = document.createElement('button')
    if (i === active) card.className = 'active'
    el.append(card)
  }
  const shown = () => [...el.children].flatMap((c, i) => (c.hasAttribute(FIT_HIDDEN) ? [] : [i]))
  const fit = (room: number) => {
    fitGallery(el, () => shown().length * 40 > room)
    return shown()
  }
  return { el, fit }
}

describe('fitGallery', () => {
  it('leaves every card where they fit', () => {
    expect(gallery(5, 2).fit(200)).toEqual([0, 1, 2, 3, 4])
  })

  it('gives up cards from the end, as few as it must', () => {
    expect(gallery(5, 2).fit(130)).toEqual([0, 1, 2])
  })

  it('keeps the card in use, wherever it stands', () => {
    expect(gallery(5, 2, 4).fit(130)).toEqual([0, 1, 4])
    expect(gallery(5, 2, 3).fit(130)).toEqual([0, 1, 3])
    expect(gallery(5, 2, 1).fit(130)).toEqual([0, 1, 2])
    expect(gallery(5, 1, 4).fit(40)).toEqual([4])
  })

  it('stops at the fewest worth showing', () => {
    expect(gallery(5, 3).fit(10)).toEqual([0, 1, 2])
  })

  it('gives the cards back when the window widens', () => {
    const g = gallery(5, 2)
    g.fit(90)
    expect(g.fit(170)).toEqual([0, 1, 2, 3])
    expect(g.fit(400)).toEqual([0, 1, 2, 3, 4])
  })
})
