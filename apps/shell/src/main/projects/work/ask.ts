import {
  createAskQuestionsSkill,
  emptyAnswerOf,
  fitAnswer,
  QUESTION_CARD_CATALOG_ID,
  type AskQuestionsDeps,
  type AskQuestionsSkill,
  type AskQuestionsVariant,
  type QuestionCardAnswer,
  type QuestionInput,
  type QuestionSurfaceView,
} from '@genoffice/agent-core'
import { oneLine } from './blocks'

/** What stands in a document for something nobody knows yet */
export const BLANK = '○○○'

const EXAMPLE = JSON.stringify({
  version: '1.0',
  createSurface: {
    surfaceId: 'missing-facts',
    catalogId: QUESTION_CARD_CATALOG_ID,
    components: [
      { id: 'root', component: 'Column', children: ['title', 'place', 'meal'] },
      { id: 'title', component: 'Text', text: 'Not in the files' },
      {
        id: 'place',
        component: 'TextField',
        label: 'Where do people gather?',
        variant: 'shortText',
        value: { '@path': '/place' },
      },
      {
        id: 'meal',
        component: 'ChoicePicker',
        label: 'Is lunch provided?',
        variant: 'mutuallyExclusive',
        options: [
          { label: 'Yes', value: 'yes' },
          { label: 'No', value: 'no' },
        ],
        value: { '@path': '/meal' },
      },
    ],
    dataModel: { place: '', meal: [] },
  },
})

const DESCRIPTION = [
  'Ask the person for facts this document cannot do without, and wait for the answers. They may come hours later. Once per document, everything in one card.',
  'Ask only for what is in no file, not in the message and not among the values. Read the files first. Leave everything else blank instead of asking.',
  `Input: one A2UI v1.0 createSurface message (catalogId "${QUESTION_CARD_CATALOG_ID}"). components is a flat list: a Column with id "root" whose children list every other component id once, in screen order. A leading Text is the card title; a Text right before an input describes it.`,
  '1-5 inputs: TextField (variant shortText, longText or number; optional placeholder) or ChoicePicker (options: 1-7 {label, value}; variant mutuallyExclusive or multipleSelection; also for yes or no). Every input needs a label and value {"@path":"/<its id>"}, and an empty entry in dataModel. No answer can be required, and no starting value is shown. Ids must not start with "ieum_". Plain text in the language of the document; do not write buttons.',
  `Result: the answers, and which questions stayed open. An open one is a blank (${BLANK}) in the document, never a guess. An invalid card returns "<location>: <reason>" lines instead; fix them and call again.`,
  `Example: ${EXAMPLE}`,
].join('\n')

const SYSTEM_PROMPT = [
  '## Questions (`ask_questions`)',
  '- Read first. Ask only for a fact the document needs that is in no file, not in the message and not among the values.',
  '- One card for the whole document, 1-5 short questions, before you write the part that needs them. Never ask in plain text: nobody reads it.',
  `- What stays unanswered is a blank (${BLANK}) in the document. Do not decide it yourself and do not ask again.`,
].join('\n')

/** The answer in words; null when the person left it open */
function answerText(input: QuestionInput, answer: QuestionCardAnswer): string | null {
  if (answer.kind === 'skip' || answer.decideForMe.includes(input.id)) return null
  const given = Object.hasOwn(answer.answers, input.id) ? answer.answers[input.id] : undefined
  const value = fitAnswer(input, given)
  if (value === undefined) return null
  if (input.kind === 'ChoicePicker') {
    const labels = input.options
      .filter((option) => (value as readonly string[]).includes(option.value))
      .map((option) => oneLine(option.label))
    return labels.length > 0 ? labels.join(', ') : null
  }
  return String(value).trim() || null
}

/** What the model is told about an answered card, now or in a later run */
export function answeredText(view: QuestionSurfaceView, answer: QuestionCardAnswer): string {
  const answered: string[] = []
  const open: string[] = []
  for (const input of view.inputs) {
    const label = oneLine(input.label)
    const text = answerText(input, answer)
    if (text === null) open.push(`- ${label}`)
    else answered.push(`- ${label}: ${text.replace(/\r?\n/g, '\n  ')}`)
  }
  return [
    ...(answered.length > 0 ? ['The person answered:', ...answered] : []),
    ...(open.length > 0
      ? [`Left open by the person. Write ${BLANK} for each, do not decide it yourself:`, ...open]
      : []),
  ].join('\n')
}

const VARIANT: AskQuestionsVariant = {
  description: DESCRIPTION,
  systemPrompt: SYSTEM_PROMPT,
  // an untouched check box or slider cannot be told from an answer
  inputs: ['TextField', 'ChoicePicker'],
  view: (view) => ({
    ...view,
    inputs: view.inputs.map(
      (input) => ({ ...input, required: false, initial: emptyAnswerOf(input) }) as QuestionInput,
    ),
  }),
  output: answeredText,
  askedAlready: `You already asked for this document. Write ${BLANK} for what is still unknown and go on.`,
}

/** `ask_questions` for a document written without a window: once, and nothing has to be answered */
export function createWorkQuestions(ask: AskQuestionsDeps['ask']): AskQuestionsSkill {
  return createAskQuestionsSkill({ ask, variant: VARIANT })
}
