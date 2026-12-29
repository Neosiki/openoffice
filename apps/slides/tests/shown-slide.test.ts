import { describe, expect, it } from 'vitest'
import type { RenderSlide } from '@genoffice/pptx-render'
import { shownSlide } from '../src/renderer/shown-slide'
import { timing } from './show-fixture'

const slideOf = (nodes: object[]) =>
  ({ widthPx: 960, heightPx: 540, nodes }) as unknown as RenderSlide
const ids = (slide: RenderSlide) => slide.nodes.map((n) => n.sourceId)
const film = { type: 'picture', sourceId: 'film', media: 'video' }
const said = { type: 'picture', sourceId: 'said', media: 'audio' }
const box = { type: 'shape', sourceId: 'box' }

describe('a slide in the show', () => {
  it('is drawn without its narration and what is hidden until it plays', () => {
    const at = timing({ narrationIds: ['said'], hiddenMediaIds: ['said', 'film'] })
    const shown = shownSlide(slideOf([film, said, box]), at, true)
    expect(ids(shown.drawn)).toEqual(['box'])
    expect(ids(shown.played)).toEqual(['film', 'said', 'box'])
    expect(ids(shownSlide(slideOf([film, said, box]), at, false).played)).toEqual(['film', 'box'])
  })

  it('has the poster of a video without the mark of the editor, in groups too, and still plays it', () => {
    const group = { type: 'group', sourceId: 'g', children: [film, box] }
    const { drawn, played } = shownSlide(slideOf([film, said, group]), undefined, true)
    expect(JSON.stringify(drawn)).not.toContain('"video"')
    expect(drawn.nodes[1]).toBe(played.nodes[1])
    expect(JSON.stringify(played).match(/"video"/g)).toHaveLength(2)
  })

  it('has a picture withheld from the AI without the frame that says so', () => {
    const slide = slideOf([{ type: 'picture', sourceId: 'p', redact: '얼굴' }])
    expect(JSON.stringify(shownSlide(slide, undefined, true).drawn)).not.toContain('얼굴')
  })

  it('is the slide itself where there is nothing to leave out', () => {
    const slide = slideOf([box, { type: 'group', sourceId: 'g', children: [box] }])
    expect(shownSlide(slide, undefined, true).drawn).toBe(slide)
  })
})
