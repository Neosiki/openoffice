/**
 * The conversation's material for slide infographics and AI-written chart
 * values: the user's words and answers, and what the AI read. Same rules as
 * the HTML editor's `conversationInfographicSources`; the deck's own text is
 * read by `infographic-evidence.ts`.
 */
import {
  ASK_QUESTIONS_TOOL,
  DRIVE_READ_TOOL,
  readQuestionRecord,
  type AgentMessage,
  type QuestionCardAnswer,
  type QuestionSurfaceView,
} from '@genoffice/agent-core'
import type { Lang } from '@genoffice/i18n'
import type { InfographicSourceText } from '@genoffice/pipelines/infographics'
import { questionAnswerText, questionRecordText, recordedAnswerText } from '@genoffice/ui'

/** Tools whose result starts with "<name> — …" on its first line, then the text read. */
const READ_TOOLS: ReadonlySet<string> = new Set([
  'read_url',
  DRIVE_READ_TOOL,
  'read_knowledge_file',
])

/** One web_search result block: "N. title", the address, then the snippet. */
function searchSources(output: string): InfographicSourceText[] {
  const out: InfographicSourceText[] = []
  const lines = output.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const head = /^\d+\.\s(.*)$/.exec(lines[i]!)
    const address = lines[i + 1]?.trim() ?? ''
    if (!head || !/^https?:\/\//i.test(address)) continue
    const title = head[1]!.trim()
    const snippet: string[] = []
    let j = i + 2
    for (; j < lines.length && !/^\d+\.\s/.test(lines[j]!); j++) snippet.push(lines[j]!.trim())
    out.push({
      name: title ? `${title} (${address})` : address,
      text: [title, ...snippet].join('\n'),
    })
    i = j - 1
  }
  return out
}

/** read_attachment: "File <name>, total characters …", a "---" line, then the text. */
function attachmentSource(output: string): InfographicSourceText | null {
  const cut = output.indexOf('\n---\n')
  if (cut < 0) return null
  const name = /^File (.*?), total characters /.exec(output.slice(0, cut))?.[1]?.trim() ?? ''
  const text = output.slice(cut + 5)
  return text.trim() ? { name, text } : null
}

/** A text with its numbers taken out, so it can name a row but not state a value. */
function withoutNumbers(text: string): string {
  return text
    .replace(/[0-9０-９]+(?:[.,][0-9０-９]+)*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * What a text-block question card answer adds to the material: the person's
 * answers under the AI's questions with the numbers taken out of the title and
 * the questions, as for an `ask_questions` card. The message the model gets
 * keeps the questions as they were.
 */
export function textCardEvidence(
  lang: Lang,
  view: QuestionSurfaceView,
  answer: QuestionCardAnswer,
): string {
  return questionAnswerText(
    lang,
    {
      ...view,
      ...(view.title !== undefined ? { title: withoutNumbers(view.title) } : {}),
      inputs: view.inputs.map((input) => ({ ...input, label: withoutNumbers(input.label) })),
    },
    answer,
  )
}

/**
 * What a stored user message adds to the material when its conversation is
 * opened again. A stored card answer ("[title]", then "- question: answer"
 * lines) no longer has its card, so the numbers go out of the title and out of
 * everything before a line's last colon; other messages count as they are.
 */
export function restoredUserText(text: string): string {
  const card = /^\[([^\n]*)\]/.exec(text)
  if (!card) return text
  const title = `[${withoutNumbers(card[1]!)}]`
  return (title + text.slice(card[0].length))
    .split('\n')
    .map((line) => {
      const at = line.startsWith('- ') ? line.lastIndexOf(': ') : -1
      return at < 0 ? line : `- ${withoutNumbers(line.slice(2, at))}${line.slice(at)}`
    })
    .join('\n')
}

/**
 * The material of this conversation an infographic or a chart value may
 * draw on: what the user wrote (and answered on question cards), and the
 * text of the attachments, pages, Drive files and search results the AI
 * read, exactly as the model received them. What the model wrote (replies,
 * plans, briefs, tool arguments) and what the deck tools echoed back is not
 * material, and nor are the loop's own user messages, which hold the deck
 * outline as well: the person's words come in `userTexts`. They carry no
 * name, so a figure built from them shows no source line; a file or page is
 * named as the tool named it.
 * Same rules as the HTML editor's `conversationInfographicSources`.
 */
export function conversationInfographicSources(
  userTexts: readonly string[],
  messages: readonly AgentMessage[],
  lang: Lang,
): InfographicSourceText[] {
  const out: InfographicSourceText[] = []
  for (const text of userTexts) if (text.trim()) out.push({ name: '', text })
  const questions = new Map<string, unknown>()
  for (const message of messages) {
    if (message.role === 'assistant') {
      for (const call of message.toolCalls ?? [])
        if (call.name === ASK_QUESTIONS_TOOL) questions.set(call.id, call.input)
      continue
    }
    // a user message of the loop also carries what the app wrote around the person's
    // words (the deck outline, a summary, a stopped run): only `userTexts` are theirs
    if (message.role !== 'tool') continue
    for (const result of message.results) {
      if (result.isError) continue
      if (result.name === ASK_QUESTIONS_TOOL) {
        const record = readQuestionRecord({
          name: ASK_QUESTIONS_TOOL,
          input: questions.get(result.id),
          output: result.output,
          isError: result.isError,
        })
        // the AI wrote the questions, the person only the answers
        const answers =
          record.kind === 'answered'
            ? record.view.inputs
                .map(
                  (input) =>
                    `${withoutNumbers(input.label)}: ${recordedAnswerText(lang, input, record.answers[input.id])}`,
                )
                .join('\n')
            : questionRecordText(lang, record)
        if (answers.trim()) out.push({ name: '', text: answers })
      } else if (result.name === 'web_search') {
        out.push(...searchSources(result.output))
      } else if (result.name === 'read_attachment') {
        const source = attachmentSource(result.output)
        if (source) out.push(source)
      } else if (READ_TOOLS.has(result.name)) {
        const newline = result.output.indexOf('\n')
        const head = newline < 0 ? result.output : result.output.slice(0, newline)
        const name = head.split(' — ')[0]!.trim()
        const body = newline < 0 ? '' : result.output.slice(newline + 1)
        if (body.trim()) out.push({ name, text: body })
      }
    }
  }
  return out
}
