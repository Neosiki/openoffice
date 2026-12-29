/**
 * The texts the slides editor and the shell's document writer share
 * (`@genoffice/pipelines/slides/writer-prompt`). The hashes were taken before the texts
 * moved out of this app: the requests of the editor stay as they were, byte for byte.
 */
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { SLIDE_TEMPLATE_EFFECTS } from '@genoffice/pipelines/slides/templates'
import {
  buildPageSystemPrompt,
  STYLE_SKILL_STRUCTURE,
  styleWithRequests,
} from '@genoffice/pipelines/slides/writer-prompt'
import type { RenderSlide } from '@genoffice/pptx-render'
import { createSlidesSkill, type DeckAccess } from '../src/renderer/ai/slides-skill'

const sha = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex')

async function designDeck(input: Record<string, unknown>): Promise<string> {
  const blank = { widthPx: 1280, heightPx: 720, nodes: [] } as unknown as RenderSlide
  const skill = createSlidesSkill({
    getSlides: () => [blank],
    getCurrent: () => 0,
    getSelectedIds: () => [],
    applySlide: () => {},
    applyDeck: () => {},
    fitWidthPx: 1280,
    modelWritesSlides: () => true,
    templateSelection: {
      current: () => null,
      refresh: async () => null,
      select: async () => undefined,
      addRequest: async () => undefined,
    },
  } as unknown as DeckAccess)
  return (await skill.executeTool({ id: 'c', name: 'design_deck', input })).output
}

describe('the texts for a model that writes slides', () => {
  it('keep every byte in the page request', () => {
    const canvas = { canvasW: 1280, canvasH: 720 }
    expect({
      structure: sha(STYLE_SKILL_STRUCTURE),
      plain: sha(buildPageSystemPrompt(canvas)),
      effects: sha(
        buildPageSystemPrompt({
          ...canvas,
          templateDevices: true,
          templateEffects: SLIDE_TEMPLATE_EFFECTS,
        }),
      ),
      requests: sha(styleWithRequests('STYLE', ['mostly blue', 'serif titles'])),
    }).toEqual({
      structure: '14a5835c6cff43fe4c9df5e6285c4b3a848dabe4e2ad1cf2d0ec98007b5569ba',
      plain: '512515df58663c340cf358a793d21594413d68fec310f3ea676ec4684643c239',
      effects: '5b6f933427f6d034213f559c5da0736521bfaf0a608e7124416d09e34abdc3cc',
      requests: '531c6a2071cdd63b2a77e9a12c1b579684421537a81c2b212cc7ef2088d5ca42',
    })
  })

  it('keep every byte in the design sheet', async () => {
    expect({
      asksForStyle: sha(await designDeck({ topic: 'Bees' })),
      ownStyle: sha(await designDeck({ topic: 'Bees', style: 'MY STYLE' })),
      exactBoxes: sha(await designDeck({ topic: 'Bees', style_template: 'research-talk' })),
      withEffects: sha(await designDeck({ topic: 'Bees', style_template: 'Policy Grid' })),
    }).toEqual({
      asksForStyle: 'e429da7b20ec9bd8f6332b754df9172de15d37e10cc446a6d2d4bb14ee37f29d',
      ownStyle: '14fb9bb4b861a91bf03d55a6f0ac3ff0b0ed6004fb80c4e823589f68456a2adc',
      exactBoxes: '1791818a8edb4f7d3661b051e5317862fa0ee4711077c4f854f4c8cb96649298',
      withEffects: '5d6c9d9220179be77e2aa1a9748ac15ca18d0ec8f99675c3ff358ce20fe0a9fc',
    })
  })
})
