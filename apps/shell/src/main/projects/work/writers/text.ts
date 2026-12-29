import {
  CREATE_DOCUMENT_MAX_CHARS,
  undoDoubledEscapes,
  type AgentToolCall,
  type AgentToolDef,
  type ToolExecution,
} from '@genoffice/agent-core'
import type { WorkFormat } from '@genoffice/project-store/work-api'
import type { CreateWriter, DocumentWriter, MadeFile, MakeDeps } from '../types'
import { BuildFailed } from './build-failed'
import { inTurn } from './command'
import { reachesOutside } from './finished-file'
import { loadsByItself } from './markdown-loads'

export type TextFormat = Extract<WorkFormat, 'md' | 'docx' | 'hwpx' | 'hwp'>

export const WRITE_DOCUMENT_TOOL = 'write_document'

/** The longest document, the same as everywhere the AI makes one */
export const TEXT_MAX_CHARS = CREATE_DOCUMENT_MAX_CHARS

const LOOKS_LIKE: Record<TextFormat, string> = {
  md: 'a Markdown file',
  docx: 'a Word document',
  hwpx: 'a Hangul document',
  hwp: 'a Hangul document',
}

const TOOL: AgentToolDef = {
  name: WRITE_DOCUMENT_TOOL,
  description:
    'Write the document in Markdown, in order. Each call adds a part behind the parts before it. The call with more false is the last part and makes the file.',
  inputSchema: {
    type: 'object',
    properties: {
      content: {
        type: 'string',
        description: 'the next part in Markdown, ending at the end of a paragraph, list or table',
      },
      more: { type: 'boolean', description: 'true when another part follows' },
    },
    required: ['content', 'more'],
  },
}

const promptOf = (format: TextFormat): string =>
  `## Writing the document (\`${WRITE_DOCUMENT_TOOL}\`)
The app makes ${LOOKS_LIKE[format]} from Markdown: headings, paragraphs, lists, tables and bold.
- Begin with the title as the one "# " heading, then use "## " and "### " for the sections.
- Use a table where the content is a table: schedules, budgets, people and tasks. No pictures, no HTML, no code fence around the document.
- Send a long document in parts of up to about 8,000 characters, each ending at the end of a paragraph, list or table. Set more to true while another part follows.
- The last part has more false. If everything is written already, send empty content with more false.`

const failed = (output: string): ToolExecution => ({
  output,
  isError: true,
  summary: WRITE_DOCUMENT_TOOL,
})

const reasonOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

function draftOf(draft: unknown): string {
  const content = (draft as { content?: unknown } | null | undefined)?.content
  return typeof content === 'string' && content.length <= TEXT_MAX_CHARS ? content : ''
}

/** Parts are whole blocks of Markdown, so an empty line keeps them apart */
function joined(before: string, part: string): string {
  if (!before || !part || before.endsWith('\n\n') || part.startsWith('\n')) return before + part
  return before + (before.endsWith('\n') ? '\n' : '\n\n') + part
}

/**
 * How long one conversion may take before its converter is taken for hung (tunable). An
 * ordinary document takes seconds; the longest one on a small PC takes minutes
 */
export const CONVERSION_LIMIT_MS = 5 * 60_000

/** Runs a converter until it answers, the run is stopped or the time is over */
async function converted(
  signal: AbortSignal | undefined,
  convert: (signal: AbortSignal) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  signal?.throwIfAborted()
  const control = new AbortController()
  const onAbort = () => control.abort(signal?.reason)
  signal?.addEventListener('abort', onAbort, { once: true })
  let isLate = false
  const timer = setTimeout(() => {
    isLate = true
    control.abort()
  }, CONVERSION_LIMIT_MS)
  try {
    return await convert(control.signal)
  } catch (error) {
    // another try would take as long
    throw isLate ? new BuildFailed('the conversion took too long') : error
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

async function build(
  format: TextFormat,
  content: string,
  deps: MakeDeps,
  signal: AbortSignal | undefined,
): Promise<MadeFile> {
  if (format === 'md') return { format, bytes: new TextEncoder().encode(`${content.trimEnd()}\n`) }
  const hangul = (docx: Uint8Array, as: 'hwp' | 'hwpx') =>
    converted(signal, (until) => deps.hangulFromDocx(docx, as, until))
  return inTurn(deps, signal, async () => {
    const docx = await converted(signal, (until) => deps.docxFromMarkdown(content, until))
    const outside = await reachesOutside(docx)
    if (outside) throw new Error(`the file would hold ${outside}`)
    if (format === 'docx') return { format, bytes: docx }
    if (format === 'hwp') {
      try {
        return { format, bytes: await hangul(docx, 'hwp') }
      } catch (error) {
        if (error instanceof BuildFailed) throw error
        // the engine cannot write everything into the older format
      }
    }
    return { format: 'hwpx', bytes: await hangul(docx, 'hwpx') }
  })
}

/** The writer of the documents made from Markdown */
export function createTextWriter(format: TextFormat): CreateWriter {
  return (deps, draft): DocumentWriter => {
    let content = draftOf(draft)
    let made: MadeFile | null = null
    let buildFailures = 0
    /** the next text takes the place of the one no file could be made of */
    let startOver = false

    const write = async (call: AgentToolCall, signal?: AbortSignal): Promise<ToolExecution> => {
      if (made) return failed('The document is made already. End with your short last words.')
      const given = typeof call.input.content === 'string' ? call.input.content : ''
      const part = given.trim() ? undoDoubledEscapes(given) : ''
      const more = call.input.more === true
      if (more && !part) return failed('content must not be empty while more is true.')
      const next = startOver && part ? part : joined(content, part)
      if (!next.trim()) return failed('The document is empty. Write its content.')
      if (next.length > TEXT_MAX_CHARS)
        return failed(
          `This part was not taken: the document would be ${next.length} characters long, the limit is ${TEXT_MAX_CHARS}. Finish with a shorter last part.`,
        )
      const loads = loadsByItself(next)
      if (loads) return failed(`This part was not taken: ${loads}. Send the part again.`)
      content = next
      startOver = false
      if (more)
        return {
          output: `Kept: ${content.length} characters so far. Send the next part.`,
          summary: WRITE_DOCUMENT_TOOL,
        }
      try {
        made = await build(format, content, deps, signal)
      } catch (error) {
        if (signal?.aborted) return failed('stopped')
        if (error instanceof BuildFailed) throw error
        if (++buildFailures > 1) throw new BuildFailed(reasonOf(error))
        startOver = true
        return failed(
          `The file could not be made: ${reasonOf(error)}\nThe text is kept. Send the whole document again in a simpler form, or empty content with more false to try the same text once more.`,
        )
      }
      return {
        output: 'The document is made. End now with one or two short sentences for the person.',
        summary: WRITE_DOCUMENT_TOOL,
      }
    }

    return {
      prompt: promptOf(format),
      tools: [TOOL],
      get made() {
        return made
      },
      draft: () => ({ content }),
      execute: (call, signal) =>
        call.name === WRITE_DOCUMENT_TOOL
          ? write(call, signal)
          : Promise.resolve(failed(`Unknown tool: ${call.name}`)),
    }
  }
}
