/**
 * How a gallery on the ribbon gives up room in a narrow window: it shows fewer cards, one at a time
 * from the end, down to the fewest worth showing (its `data-fit-gallery`). The card in use stays.
 *
 * What is left out is told by an attribute, not a class: React writes className anew when a card
 * renders again and would wipe it.
 */
export const FIT_HIDDEN = 'data-fit-hidden'

export function fitGallery(gallery: Element, overflows: () => boolean): void {
  const cards = [...gallery.children]
  for (const card of cards) card.removeAttribute(FIT_HIDDEN)
  const least = Number(gallery.getAttribute('data-fit-gallery')) || 1
  while (cards.length > least && overflows()) {
    const last = cards.length - 1
    const out = cards[last]!.classList.contains('active') ? last - 1 : last
    cards.splice(out, 1)[0]!.setAttribute(FIT_HIDDEN, '')
  }
}
