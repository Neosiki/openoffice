import { describe, expect, it } from 'vitest'
import { embedWidth } from '../src/renderer/editor/wikiEmbed'

describe('the size of an embedded picture', () => {
  it('is read as width by height', () => {
    expect(embedWidth('![[그림.png|200x300]]')).toBe(200)
    expect(embedWidth('![[그림.png|640X480]]')).toBe(640)
  })

  it('is read after a caption', () => {
    expect(embedWidth('![[그림.png|설명|200]]')).toBe(200)
    expect(embedWidth('![[그림.png|설명|200x100]]')).toBe(200)
  })

  it('is not made of a caption that only has numbers in it', () => {
    expect(embedWidth('![[그림.png|2026년]]')).toBeNull()
    expect(embedWidth('![[그림.png|3x 확대]]')).toBeNull()
    expect(embedWidth('![[그림.png|200|설명]]')).toBeNull()
  })
})
