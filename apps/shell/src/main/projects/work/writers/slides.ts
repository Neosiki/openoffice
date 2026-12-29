import { writeFile } from 'node:fs/promises'
import type { AgentToolCall, AgentToolDef, ToolExecution } from '@genoffice/agent-core'
import type { CreateWriter, DocumentWriter, MadeFile } from '../types'
import {
  answers,
  CommandFailed,
  listOf,
  safeBytes,
  recordOf,
  withCommand,
  type Command,
} from './command'
import { chooseDesign, DESIGN_PROMPT, designSheet, type DeckDesign } from './slides-design'
import { pageSpec, pageTexts, smallText } from './slides-page'

/**
 * A PowerPoint deck: the model settles a design, then writes the pages two at a time. Every
 * page is built and measured when it comes, so that it is fixed while the model still has it
 * in mind; the last call joins the pages (spec 4, decision 0192).
 */

const DECK_PAGES = 40

/** A longer argument risks arriving cut, and the connection stays silent while it is written */
const PAGES_PER_CALL = 2

/**
 * How often findings about one page are sent back before the page is taken as it is. The
 * command measures text without the real fonts, so a finding can be wrong for good.
 */
const FIX_ROUNDS = 2

const TOOLS: AgentToolDef[] = [
  {
    name: 'design_slides',
    description:
      'Once, before write_slides: settles the design and returns the design sheet with the style and the format of a page.',
    inputSchema: {
      type: 'object',
      properties: {
        topic: { type: 'string', description: 'What the deck is about' },
        template: {
          type: 'string',
          description:
            'Name of a design template. Left out: the default. "own": you write the style yourself',
        },
        style: {
          type: 'string',
          description:
            'With "own": the complete style. With a template: only a wish of the person on top of it',
        },
      },
      required: ['topic'],
    },
  },
  {
    name: 'write_slides',
    description: `Writes pages of the deck, at most ${PAGES_PER_CALL} per call and ${DECK_PAGES} in all. Each page is built and measured; what is wrong comes back with its number. Send a number again to replace that page.`,
    inputSchema: {
      type: 'object',
      properties: {
        pages: {
          type: 'array',
          maxItems: PAGES_PER_CALL,
          items: {
            type: 'object',
            properties: {
              number: { type: 'integer', description: 'Place in the deck, the cover is 1' },
              title: { type: 'string' },
              spec: {
                type: 'object',
                description: 'The page in the format of the design sheet: {background, elements}',
              },
            },
            required: ['number', 'title', 'spec'],
          },
        },
        more: {
          type: 'boolean',
          description: 'true while pages are still to come; false makes the file',
        },
      },
      required: ['pages', 'more'],
    },
  },
]

const PROMPT = `Write the deck with design_slides, then write_slides.
- First plan the pages for yourself: a cover, one message per page, varied layouts, a closing page. Without a wish for a length, 6 to 12 pages.
- Call design_slides once and follow its sheet on every page.
- Send the pages in order, ${PAGES_PER_CALL} at a time, with "more": true until the last ones. A page that comes back with a problem: fix it and send its number again, together with the next page if you like.
- No pictures, photos or links to pictures: text, shapes and tables only. Show figures as a table or as bars drawn from shapes.
- A slide is read across a room: short phrases, not sentences of a report.
${DESIGN_PROMPT}`

interface Page {
  title: string
  spec: Record<string, unknown>
  /** What the build and the audit still find */
  findings: string[]
  /** How often they were sent back */
  told: number
}

function pageOf(raw: unknown): Page | null {
  const { title, spec, findings, told } = recordOf(raw)
  const read = pageSpec(spec)
  if ('problem' in read) return null
  return {
    title: String(title ?? ''),
    spec: read.spec,
    findings: listOf(findings).map(String),
    told: typeof told === 'number' ? told : 0,
  }
}

function designOf(raw: unknown): DeckDesign | null {
  const { topic, template, style } = recordOf(raw)
  if (typeof topic !== 'string') return null
  return {
    topic,
    ...(typeof template === 'string' ? { template } : {}),
    ...(typeof style === 'string' ? { style } : {}),
  }
}

export const createSlidesWriter: CreateWriter = (deps, draft): DocumentWriter => {
  const before = recordOf(draft)
  let design = designOf(before.design)
  const pages = new Map<number, Page>()
  for (const [i, raw] of listOf(before.pages).entries()) {
    const number = Number(recordOf(raw).number ?? i + 1)
    const page = pageOf(raw)
    if (page && isPageNumber(number)) pages.set(number, page)
  }
  let made: MadeFile | null = null
  const resumed = pages.size > 0

  const inOrder = () => [...pages.entries()].sort(([a], [b]) => a - b)
  const missing = (): number[] => {
    const last = Math.max(0, ...pages.keys())
    return Array.from({ length: last }, (_, i) => i + 1).filter((n) => !pages.has(n))
  }

  function settle(call: AgentToolCall): ToolExecution {
    const { ok, say, refuse } = answers(call)
    const text = (key: string) => String(call.input[key] ?? '').trim()
    // half a deck in another design would not be one deck
    if (!design || pages.size === 0) {
      const chosen = chooseDesign(text('topic'), text('template'), text('style'))
      if ('problem' in chosen) return refuse(chosen.problem)
      if ('ask' in chosen) return say(chosen.ask)
      design = chosen.design
    }
    const written = inOrder().map(
      ([n, { title, spec }]) =>
        `- page ${n}, "${title}": ${pageTexts(spec).join(' / ').slice(0, 300)}`,
    )
    return ok(
      designSheet(design) +
        (written.length
          ? `\n\n## Pages already written in this design\n${written.join('\n')}`
          : ''),
    )
  }

  async function write(call: AgentToolCall, signal?: AbortSignal): Promise<ToolExecution> {
    const { ok, say, refuse } = answers(call)
    if (made) return say('The deck is already made. Nothing more to write.')
    if (!design)
      return refuse('Call design_slides first; its sheet holds the style and the page format.')
    const given = listOf(call.input.pages).map(recordOf)
    if (given.length > PAGES_PER_CALL)
      return refuse(
        `At most ${PAGES_PER_CALL} pages per call, this one had ${given.length}. None was taken; send them again in smaller parts.`,
      )

    const lines: string[] = []
    let refused = false
    const send = (number: number, problem: string) => {
      refused = true
      lines.push(`Page ${number} was not taken: ${problem}.`)
    }
    for (const raw of given) {
      const number = raw.number === undefined ? nextNumber(raw.title) : Number(raw.number)
      if (!isPageNumber(number)) {
        refused = true
        lines.push(
          `A page was not taken: "number" is 1 to ${DECK_PAGES}, a deck has at most ${DECK_PAGES} pages.`,
        )
        continue
      }
      const read = pageSpec(raw.spec)
      if ('problem' in read) {
        send(number, read.problem)
        continue
      }
      try {
        const findings = await withCommand(deps, signal, (command) =>
          measurePage(command, read.spec),
        )
        const old = pages.get(number)
        // a fix that made the page worse does not replace it
        if (old?.findings.length && findings.length > old.findings.length && old.told >= FIX_ROUNDS)
          continue
        pages.set(number, {
          title: String(raw.title ?? ''),
          spec: read.spec,
          findings,
          told: old?.told ?? 0,
        })
      } catch (error) {
        if (!(error instanceof CommandFailed)) throw error
        send(number, `it did not build (${error.message}). Fix its spec and send it again`)
      }
    }

    const more = call.input.more === true
    const open = inOrder().filter(([, { findings, told }]) => findings.length && told < FIX_ROUNDS)
    for (const [number, page] of open) {
      page.told++
      lines.push(
        `Page ${number} is kept, but fix this and send it again: ${page.findings.join('; ')}.`,
      )
    }
    const gaps = missing()
    const state = pages.size
      ? `Pages kept: ${inOrder()
          .map(([n]) => n)
          .join(', ')}.`
      : ''
    if (gaps.length && !more) lines.push(`Still missing: page ${gaps.join(', ')}.`)
    if (more || refused || open.length || gaps.length || pages.size === 0) {
      if (pages.size === 0 && !lines.length) lines.push('The deck has no page yet.')
      const next = more ? 'Go on with the next pages.' : 'The file is not made yet.'
      const output = [...lines, state, next].filter(Boolean).join('\n')
      return refused || !more ? refuse(output) : ok(output)
    }

    try {
      made = { bytes: await buildDeck(signal), format: 'pptx' }
    } catch (error) {
      if (!(error instanceof CommandFailed)) throw error
      return refuse(
        `The app could not make the file: ${error.message}. The pages are kept. Call write_slides with "pages": [] and "more": false to try again.`,
      )
    }
    return ok(`The deck is made. It has ${pages.size} pages.`)
  }

  /** For a page without a number: the one it fixes, else the first free place */
  function nextNumber(title: unknown): number {
    const same = inOrder().find(([, p]) => p.findings.length && p.title === title)
    return same?.[0] ?? missing()[0] ?? pages.size + 1
  }

  function buildDeck(signal?: AbortSignal): Promise<Uint8Array> {
    const specs = inOrder().map(([, { spec }]) => spec)
    return withCommand(deps, signal, async (command) => {
      const { detail } = await createDeck(command, specs)
      const lost = listOf(detail?.issues).find((issue) => recordOf(issue).error)
      if (lost)
        throw new CommandFailed(
          `page ${Number(recordOf(lost).page) + 1}: ${String(recordOf(lost).error)}`,
        )
      return safeBytes(command, DECK_FILE)
    })
  }

  return {
    prompt: resumed
      ? `${PROMPT}\nThis work was stopped before and goes on now. Pages already written and kept: ${inOrder()
          .map(([n, { title }]) => `${n} "${title}"`)
          .join(
            ', ',
          )}. Call design_slides for the sheet they follow, then write the pages after them.`
      : PROMPT,
    tools: TOOLS,
    async execute(call, signal) {
      if (call.name === 'design_slides') return settle(call)
      if (call.name === 'write_slides') return write(call, signal)
      return answers(call).refuse(`There is no tool ${call.name}.`)
    },
    get made() {
      return made
    },
    draft: () => ({
      ...(design ? { design } : {}),
      pages: inOrder().map(([number, page]) => ({ number, ...page })),
    }),
  }
}

const isPageNumber = (value: number): boolean =>
  Number.isInteger(value) && value >= 1 && value <= DECK_PAGES

const DECK_FILE = 'deck.pptx'

async function createDeck(command: Command, specs: readonly unknown[], ...flags: string[]) {
  const spec = command.path('deck.json')
  await writeFile(spec, JSON.stringify({ pages: specs }), 'utf8')
  return command.run([
    ...['create', '--type', 'pptx', '--spec', spec, '--out', command.path(DECK_FILE)],
    ...flags,
  ])
}

/** Builds one page alone; one that cannot be built rejects, the rest is what to fix */
async function measurePage(command: Command, spec: Record<string, unknown>): Promise<string[]> {
  const { detail } = await createDeck(command, [spec], '--audit')
  const dropped = listOf(detail?.issues).flatMap((issue) => listOf(recordOf(issue).warnings))
  // the ids are of the built file, which the model never sees; the text next to them is its own
  const audit = listOf(recordOf(detail?.audit).issues).map((issue) =>
    String(recordOf(issue).message).replace(/\be_[\w-]+/g, 'text '),
  )
  const small = smallText(spec)
  return [...dropped, ...audit, ...(small ? [small] : [])].map(String)
}
