import { beforeEach, describe, expect, it } from 'vitest'
import { addMedia, addPicture, createBlankPptx, openPptx, savePptx } from '../src/index'
import type { OpenedPptx } from '../src/index'

/**
 * Cameras, phones and some programs write PNG, JPG and MP4 in capitals, and a deck with such files
 * may declare the extension so. With a second declaration in small letters PowerPoint does not open
 * the deck at all.
 */
describe('an extension that a deck declares in capitals', () => {
  let opened: OpenedPptx
  const TYPES = '[Content_Types].xml'
  const types = () => opened.archive.readText(TYPES)!
  const declare = (tag: string) => {
    const xml = types().replace('</Types>', `${tag}</Types>`)
    opened.archive.entries.set(TYPES, Buffer.from(xml))
    return xml
  }
  const offset = { x: 0, y: 0, cx: 914400, cy: 914400 }

  beforeEach(async () => {
    opened = await openPptx(await createBlankPptx())
  })

  it('is not declared again for a picture', () => {
    const before = declare('<Default Extension="JPG" ContentType="image/jpeg"/>')
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0])
    addPicture(opened, opened.deck.slides[0]!, { bytes, ext: 'jpg', offset })
    expect(types()).toBe(before)
  })

  it('is not declared again for a film', () => {
    declare('<Default Extension="PNG" ContentType="image/png"/>')
    declare('<Default Extension="MP4" ContentType="video/mp4"/>')
    addMedia(opened, 0, { kind: 'video', bytes: new Uint8Array(16), ext: 'mp4', offset })
    expect(types().match(/Extension="mp4"/gi)).toHaveLength(1)
    expect(types().match(/Extension="png"/gi)).toHaveLength(1)
  })

  it('is declared once when a deck that has it twice is saved', async () => {
    const once = declare('<Default Extension="JPG" ContentType="image/jpeg"/>')
    declare('<Default Extension="jpg" ContentType="image/jpeg"/>')
    const saved = await openPptx(await savePptx(opened))
    expect(saved.archive.readText(TYPES)).toBe(once)
  })
})
