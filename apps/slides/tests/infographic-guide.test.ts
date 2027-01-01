// @vitest-environment node
/**
 * What the slides AI is told about infographics (decision 0241, PPTX side):
 * the tool and op schemas later steps implement, and the prompt fragments for
 * the chat, the deck planner and the page writer.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { RenderSlide } from '@genoffice/pptx-render'
import { INFOGRAPHIC_GUIDE, INFOGRAPHIC_KINDS } from '@genoffice/pipelines/infographics'
import {
  createSlidesSkill,
  INSERT_INFOGRAPHIC_TOOL,
  type DeckAccess,
} from '../src/renderer/ai/slides-skill'
import { DECK_WRITER_NOTE, DECK_WRITER_TOOLS } from '../src/renderer/ai/deck-writer'
import {
  INFOGRAPHIC_CHART_KINDS,
  INFOGRAPHIC_CHAT_RULES,
  INFOGRAPHIC_ELEMENT_FORMAT,
  INFOGRAPHIC_ELEMENT_TYPE,
  INFOGRAPHIC_OUTLINE_RULES,
  infographicPageRules,
} from '../src/renderer/ai/infographic-guide'
import { buildPageSystemPrompt } from '@genoffice/pipelines/slides/writer-prompt'

type Schema = Record<string, unknown> & {
  properties?: Record<string, Schema>
  items?: Schema
  required?: string[]
}

const blank = { widthPx: 1280, heightPx: 720, nodes: [] } as unknown as RenderSlide

function skillFor(patch: Partial<DeckAccess> = {}) {
  return createSlidesSkill({
    getSlides: () => [blank],
    getCurrent: () => 0,
    getSelectedIds: () => [],
    applySlide: () => {},
    applyDeck: () => {},
    fitWidthPx: 1280,
    // the panel wires infographics; without them insert_infographic is not offered
    infographics: {},
    ...patch,
  } as unknown as DeckAccess)
}

const toolOf = (name: string, patch: Partial<DeckAccess> = {}) => {
  const tool = skillFor(patch).tools.find((t) => t.name === name)
  expect(tool, name).toBeDefined()
  return tool!
}

const occurrences = (text: string, part: string) => text.split(part).length - 1

describe('insert_infographic', () => {
  it('is offered on both connections, with the pinned schema', () => {
    expect(toolOf('insert_infographic')).toBe(INSERT_INFOGRAPHIC_TOOL)
    expect(toolOf('insert_infographic', { modelWritesSlides: () => true })).toBe(
      INSERT_INFOGRAPHIC_TOOL,
    )
    const schema = INSERT_INFOGRAPHIC_TOOL.inputSchema as Schema
    expect(schema.required).toEqual(['slideIndex', 'box', 'request'])
    const props = schema.properties!
    expect(Object.keys(props)).toEqual(['slideIndex', 'box', 'request', 'replace'])
    expect(props.slideIndex!.type).toBe('integer')
    expect(props.box!.type).toBe('object')
    expect(props.box!.required).toEqual(['x', 'y', 'w', 'h'])
    for (const key of ['x', 'y', 'w', 'h']) expect(props.box!.properties![key]!.type).toBe('number')
    expect(props.replace!.type).toBe('array')
    expect(props.replace!.items!.type).toBe('string')

    const request = props.request!
    expect(request.type).toBe('object')
    expect(request.required).toEqual(['kind', 'title', 'sample', 'rows'])
    expect(request.properties!.kind!.enum).toEqual([...INFOGRAPHIC_KINDS])
    expect(request.properties!.sample!.type).toBe('boolean')
    const row = request.properties!.rows!.items!
    const fields = ['label', 'text', 'value', 'unit', 'period', 'evidence']
    expect(row.required).toEqual(fields)
    expect(Object.keys(row.properties!)).toEqual(fields)
    expect(row.properties!.value!.type).toEqual(['number', 'null'])
  })

  it('explains adding versus replacing, and when not to touch the page', () => {
    const text = INSERT_INFOGRAPHIC_TOOL.description
    expect(text).toContain('every other element of the page stays')
    expect(text).toContain('removed in the same edit')
    expect(text).toContain('clearly asks')
    expect(text).toContain('make it prettier')
    expect(text).toContain('typos')
    expect(text).toContain('ask_questions')
    expect(text).toContain('14pt')
    expect(text).toContain('refused')
  })
})

describe('charts of the other tools', () => {
  it('are described without quotes: only an infographic is checked against the material', () => {
    expect(JSON.stringify(toolOf('edit_chart'))).not.toContain('evidence')
    expect(toolOf('apply_ops').description).not.toContain('evidence')
    expect(INFOGRAPHIC_CHAT_RULES).toContain('take their figures with dataSource as always')
  })
})

describe('chat instructions', () => {
  it('carry the infographic rules once, on both connections', () => {
    for (const writes of [false, true]) {
      const prompt = skillFor({ modelWritesSlides: () => writes }).systemPrompt
      expect(occurrences(prompt, INFOGRAPHIC_CHAT_RULES)).toBe(1)
      expect(occurrences(prompt, INFOGRAPHIC_GUIDE)).toBe(1)
    }
  })

  it('name the three places, the intent rule, the sources and the sample rule', () => {
    for (const part of [
      'generate_deck',
      'regenerate_slide',
      'design_deck and write_slides',
      'insert_infographic',
      'replace =',
      '"Make it prettier"',
      'question cards',
      'read_url and web_search results',
      'the text already in this deck',
      'Text written by a model is never evidence',
      'call ask_questions with one required longText TextField',
      'Never build a chart, plot, gauge or progress ring out of shapes',
      '"sample": true',
      'confirm',
    ])
      expect(INFOGRAPHIC_CHAT_RULES).toContain(part)
  })

  it('say when a diagram is SmartArt and when it is an infographic', () => {
    expect(INFOGRAPHIC_CHAT_RULES).toContain('when the user says SmartArt')
    expect(INFOGRAPHIC_CHAT_RULES).toContain('is changed with the SmartArt ops')
    expect(INFOGRAPHIC_CHAT_RULES).toContain(
      'does not go in through a chart, a table, SmartArt or shapes',
    )
  })

  it('tell the chat-only connection about the page spec element', () => {
    expect(DECK_WRITER_NOTE).toContain(`"type":"${INFOGRAPHIC_ELEMENT_TYPE}"`)
    const writeSlides = DECK_WRITER_TOOLS.find((t) => t.name === 'write_slides')!
    const pages = (writeSlides.inputSchema as Schema).properties!.pages!
    expect(String(pages.items!.properties!.spec!.description)).toContain(
      `"type":"${INFOGRAPHIC_ELEMENT_TYPE}"`,
    )
  })
})

describe('page writer fragment', () => {
  const request = infographicPageRules('request')
  const sheet = infographicPageRules('sheet')

  it('holds the element shape and every kind', () => {
    for (const text of [request, sheet]) {
      expect(text).toContain(INFOGRAPHIC_ELEMENT_FORMAT)
      expect(text).toContain('"type":"infographic","x":')
      expect(text).toContain('"request":{')
      for (const kind of INFOGRAPHIC_KINDS) expect(text).toContain(kind)
      for (const kind of INFOGRAPHIC_CHART_KINDS) expect(text).toContain(kind)
      expect(text).toContain('native PowerPoint chart')
      expect(text).toContain('14pt')
      expect(text).toContain('never compose the same figure from shapes')
    }
  })

  it('the page request carries the kind guide once; the sheet leans on the chat instructions', () => {
    expect(occurrences(request, INFOGRAPHIC_GUIDE)).toBe(1)
    expect(sheet).not.toContain(INFOGRAPHIC_GUIDE)
  })

  it('has the page writer quote evidence verbatim from the brief or reference material', () => {
    expect(request).toContain('word for word from the quotes in the brief or from the reference')
    expect(request).toContain('only where the brief names one')
  })

  it('leaves the page writer system prompt as it was', () => {
    const prompt = buildPageSystemPrompt({ canvasW: 1280, canvasH: 720 })
    expect(prompt).not.toContain('infographic')
  })
})

describe('deck planner', () => {
  it('asks the briefs to carry the verbatim quotes', () => {
    expect(INFOGRAPHIC_OUTLINE_RULES).toContain('Infographic: <kind>')
    expect(INFOGRAPHIC_OUTLINE_RULES).toContain('word for word and in quotation marks')
    expect(INFOGRAPHIC_OUTLINE_RULES).toContain('the label and the value together')
    for (const kind of INFOGRAPHIC_KINDS) expect(INFOGRAPHIC_OUTLINE_RULES).toContain(`- ${kind} (`)
  })

  it('is part of the outline request the panel sends', () => {
    const panel = readFileSync(join(__dirname, '../src/renderer/ai/AiPanel.tsx'), 'utf8')
    const start = panel.indexOf('planDeckOutline: async')
    const end = panel.indexOf('const styleBlock', start)
    expect(start).toBeGreaterThan(0)
    expect(panel.slice(start, end)).toContain('INFOGRAPHIC_OUTLINE_RULES')
  })
})
