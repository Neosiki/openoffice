import { describe, it, expect } from 'vitest'
import { paragraphsBlank } from '../src/renderer/textbox-insert'

describe('paragraphsBlank (empty click-to-type boxes are discarded)', () => {
  it('no paragraphs or only empty runs count as blank', () => {
    expect(paragraphsBlank([])).toBe(true)
    expect(paragraphsBlank([{ runs: [{ text: '' }] }])).toBe(true)
    expect(paragraphsBlank([{ runs: [] }, { runs: [{ text: '' }, { text: '' }] }])).toBe(true)
  })

  it('any character, including whitespace, keeps the box', () => {
    expect(paragraphsBlank([{ runs: [{ text: 'a' }] }])).toBe(false)
    expect(paragraphsBlank([{ runs: [{ text: '' }] }, { runs: [{ text: ' ' }] }])).toBe(false)
  })
})
