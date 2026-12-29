import {
  findSlideTemplate,
  listSlideDeckStructures,
  listSlideTemplates,
  presentationStyleSheet,
} from '@genoffice/pipelines/slides/templates'
import {
  buildDesignSheet,
  STYLE_SKILL_STRUCTURE,
  styleWithRequests,
} from '@genoffice/pipelines/slides/writer-prompt'

/** The design of a deck: which one applies, and the sheet the model writes its pages from. */

export interface DeckDesign {
  topic: string
  /** Id of a built-in template; absent when the model wrote the style */
  template?: string
  /** The model's own style, or what is asked for on top of the template */
  style?: string
}

/** Plain and laid out on exact boxes, which also a small model keeps to */
const DEFAULT_TEMPLATE = 'research-talk'

/** What `template` says when the model writes the style itself */
const OWN_STYLE = 'own'

/** The few to name in the prompt; the others are found by name */
const SUGGESTED: readonly { id: string; suits: string }[] = [
  { id: DEFAULT_TEMPLATE, suits: 'reports, studies and lectures; plain white, the default' },
  { id: 'blue-professional', suits: 'proposals and business reports' },
  { id: 'signal', suits: 'formal briefings and annual reviews' },
  { id: 'grove', suits: 'lessons, workshops and talks for a general audience' },
]

const nameOf = (id: string): string => findSlideTemplate(id)?.name ?? id

export const DESIGN_PROMPT = `Templates that suit most work:\n${SUGGESTED.map(
  ({ id, suits }) => `- "${nameOf(id)}": ${suits}`,
).join('\n')}
How decks of a kind usually run:\n${listSlideDeckStructures()
  .map(({ titleEn, summaryEn }) => `- ${titleEn}: ${summaryEn}`)
  .join('\n')}`

/** The design a call settles, or what the model has to do first */
export function chooseDesign(
  topic: string,
  template: string,
  style: string,
): { design: DeckDesign } | { ask: string } | { problem: string } {
  if (template.toLowerCase() === OWN_STYLE || (!template && style))
    return style
      ? { design: { topic, style } }
      : {
          ask: `Write the style of this deck in exactly this structure and call design_slides again with it in "style" and "template": "${OWN_STYLE}":\n\n${STYLE_SKILL_STRUCTURE}`,
        }
  const found = findSlideTemplate(template || DEFAULT_TEMPLATE)
  if (!found)
    return {
      problem: `There is no template "${template}". Leave it out for the default, or use one of: ${listSlideTemplates()
        .map(({ name }) => name)
        .join(', ')}.`,
    }
  return { design: { topic, template: found.id, ...(style ? { style } : {}) } }
}

export function designSheet({ template: id, style }: DeckDesign): string {
  const template = id ? findSlideTemplate(id) : undefined
  return buildDesignSheet({
    style: template
      ? styleWithRequests(presentationStyleSheet(template.styleSheet), style ? [style] : [])
      : (style ?? ''),
    blocks: template?.pageGuide ? [template.pageGuide] : [],
    page: {
      canvasW: 1280,
      canvasH: 720,
      templateDevices: template !== undefined,
      ...(template?.effects ? { templateEffects: template.effects } : {}),
    },
    images: 'There are no "available images": no page has an image element.',
    rules:
      'Content pages of one deck do not repeat a layout back to back. Use only real names, figures and facts from the material. What nobody told you stays ○○○; this is the one placeholder allowed.',
  })
}
