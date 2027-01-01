import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

/**
 * A model for the walks through documents handed to the AI (project-work.spec.ts): a server on
 * this computer that speaks the wire format of an OpenAI compatible service, so everything
 * between the project's tab and the network runs as it does for a person. It calls the real
 * tools; what it asks for is scripted here.
 */

export interface ToolUse {
  name: string
  input: Record<string, unknown>
}

/** Words, or calls of tools */
export type Reply = string | ToolUse[]

export type Kind = 'talk' | 'document' | 'closing' | 'draft'

/** One request of the app, as the model sees it */
export interface Turn {
  kind: Kind
  /** The document it is about, with its extension */
  document?: string
  system: string
  tools: string[]
  /** Results of the calls the model made in this run, the last one last */
  results: string[]
  /** What the person said last */
  said: string
  /** Everything the request holds */
  body: string
}

export type Writer = (turn: Turn) => Reply

export const call = (name: string, input: Record<string, unknown> = {}): ToolUse[] => [
  { name, input },
]

const PLAIN = '#1F2937'
const text = (words: string, y: number, sizePt: number) => ({
  type: 'text',
  ...{ x: 80, y, w: 1100, h: sizePt * 3 },
  paragraphs: [{ runs: [{ text: words, sizePt, color: PLAIN }] }],
})

/** A page of a deck with a title and one line */
export const page = (number: number, title: string, line: string) => ({
  ...{ number, title },
  spec: { background: '#FFFFFF', elements: [text(title, 90, 36), text(line, 280, 22)] },
})

/** Writes a small document of any format, in as many steps as a model takes */
export const plainly: Writer = ({ document = '', results, tools }) => {
  const title = document.replace(/\.[^.]*$/, '')
  if (tools.includes('write_document')) {
    if (results.length === 0) {
      return call('write_document', { content: `# ${title}\n\n첫 부분입니다.`, more: true })
    }
    if (results.length === 1) {
      return call('write_document', { content: '## 다음\n\n마지막 부분입니다.', more: false })
    }
  }
  if (tools.includes('write_workbook') && results.length === 0) {
    const columns = [
      { title: '항목', kind: 'text' },
      { title: '금액', kind: 'amount' },
    ]
    const rows = [
      ['대관료', 1000000],
      ['식비', 250000],
    ]
    const total = { label: '합계', columns: ['금액'] }
    return call('write_workbook', { sheets: [{ name: '예산', columns, rows, total }] })
  }
  if (tools.includes('write_slides')) {
    if (results.length === 0) return call('design_slides', { topic: title })
    if (results.length === 1) {
      const pages = [page(1, title, '표지'), page(2, '일정', '오전과 오후')]
      return call('write_slides', { pages, more: false })
    }
  }
  return `${title}을 만들었습니다.`
}

export class FakeAi {
  /** What it answers in the conversation, one after another */
  readonly talk: Reply[] = []
  /** By the name of the document, with its extension; the others are written `plainly` */
  readonly writers = new Map<string, Writer>()
  closing: Reply[] = []
  /** For a draft of the instructions */
  draft: Writer = () => '없습니다.'
  /** Every request that got this far, refused ones too */
  readonly turns: Turn[] = []
  /** The allowance is used up: every request is refused */
  isUsedUp = false
  /** ... but the conversation, as if it had another connection */
  talksDespiteLimit = false
  /** Sees every request that is to be answered, before `hold` counts */
  gate: (turn: Turn) => Promise<void> = async () => {}
  /** An answer arrives in pieces of so many characters */
  pieceChars = 400
  /** The most documents that were being written at one moment */
  most = 0
  private readonly open = new Map<ServerResponse, Turn>()
  private readonly holds = new Set<string>()
  private readonly waiting: { turn: Turn; go: () => void }[] = []
  private server: Server | null = null

  /** The port stays the same when the app is started again */
  async listen(): Promise<string> {
    const server = createServer((req, res) => {
      this.answer(req, res).catch((error: unknown) => {
        console.error('[fake AI]', error)
        res.destroy()
      })
    })
    this.server = server
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`
  }

  async close(): Promise<void> {
    const { server } = this
    if (!server) return
    server.closeAllConnections()
    await new Promise<void>((done) => server.close(() => done()))
  }

  /** Nothing of the test before counts any more */
  reset(): void {
    this.talk.length = 0
    this.turns.length = 0
    this.writers.clear()
    this.holds.clear()
    this.gate = async () => {}
    this.most = 0
  }

  /** Requests for this document are not answered until `release` */
  hold(document: string): void {
    this.holds.add(document)
  }

  release(document: string): void {
    this.holds.delete(document)
    for (const each of this.waiting.splice(0)) {
      if (each.turn.document === document) each.go()
      else this.waiting.push(each)
    }
  }

  /** Requests for documents that are under way now */
  underWay(): string[] {
    return [...this.open.values()].flatMap(({ document }) => document ?? [])
  }

  of(document: string): Turn[] {
    return this.turns.filter((turn) => turn.document === document)
  }

  private async answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!req.url?.includes('chat/completions')) {
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ data: [{ id: MODEL }] }))
      return
    }
    const parts: Buffer[] = []
    for await (const part of req) parts.push(part as Buffer)
    const turn = turnOf(Buffer.concat(parts).toString('utf8'))
    this.turns.push(turn)
    if (this.isUsedUp && !(this.talksDespiteLimit && turn.kind === 'talk')) {
      const resets = String(Date.now() + 3 * 60 * 60_000)
      res.writeHead(429, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          error: {
            message: 'Rate limit exceeded: free-models-per-day',
            metadata: { headers: { 'X-RateLimit-Reset': resets } },
          },
        }),
      )
      return
    }
    this.open.set(res, turn)
    this.most = Math.max(this.most, this.underWay().length)
    res.on('close', () => this.open.delete(res))
    await this.gate(turn)
    if (turn.document && this.holds.has(turn.document)) {
      await new Promise<void>((go) => {
        this.waiting.push({ turn, go })
        res.on('close', go)
      })
    }
    if (!res.destroyed) send(res, this.replyTo(turn), this.pieceChars)
  }

  private replyTo(turn: Turn): Reply {
    if (turn.kind === 'closing') return this.closing.shift() ?? '모두 만들었습니다.'
    if (turn.kind === 'draft') return this.draft(turn)
    if (turn.kind === 'talk') return this.talk.shift() ?? '네, 알겠습니다.'
    return (this.writers.get(turn.document ?? '') ?? plainly)(turn)
  }
}

export const MODEL = 'fake-model'

interface Message {
  role: string
  content: string | { text?: string }[] | null
}

const textIn = ({ content }: Message): string =>
  typeof content === 'string' ? content : (content ?? []).map(({ text: t }) => t ?? '').join('\n')

/** How the instructions of a run begin that writes, changes or copies one document */
const DOCUMENT_RUN =
  /^You (write one new document for|change one document of|make a new document for) a person/m

function kindOf(system: string, tools: string[]): Kind {
  if (tools.includes('propose_rules')) return 'draft'
  if (DOCUMENT_RUN.test(system)) return 'document'
  return system.includes('## What is left to answer') ? 'closing' : 'talk'
}

function turnOf(body: string): Turn {
  const { messages, tools = [] } = JSON.parse(body) as {
    messages: Message[]
    tools?: { function: { name: string } }[]
  }
  const system = messages
    .filter(({ role }) => role === 'system')
    .map(textIn)
    .join('\n')
  const names = tools.map((tool) => tool.function.name)
  const last = messages.findLastIndex(({ role }) => role === 'user')
  const document = /<work-document>\s*Name: (.+)/.exec(system)?.[1]
  return {
    kind: kindOf(system, names),
    ...(document !== undefined && { document }),
    ...{ system, body, tools: names },
    results: messages.slice(last + 1).flatMap((m) => (m.role === 'tool' ? [textIn(m)] : [])),
    said: last < 0 ? '' : textIn(messages[last]!),
  }
}

const piecesOf = (whole: string, chars: number): string[] =>
  Array.from({ length: Math.ceil(whole.length / chars) }, (_, i) =>
    whole.slice(i * chars, (i + 1) * chars),
  )

let calls = 0

/** The answer the way a model gives it, piece by piece */
function send(res: ServerResponse, reply: Reply, chars: number): void {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  const say = (delta: object, finish: string | null = null) =>
    res.write(
      `data: ${JSON.stringify({
        ...{ id: 'fake', object: 'chat.completion.chunk', model: MODEL },
        choices: [{ index: 0, delta, finish_reason: finish }],
      })}\n\n`,
    )
  if (typeof reply === 'string') for (const content of piecesOf(reply, chars)) say({ content })
  else {
    for (const [index, { name, input }] of reply.entries()) {
      const head = { index, id: `call_${++calls}`, type: 'function' }
      say({ tool_calls: [{ ...head, function: { name, arguments: '' } }] })
      for (const piece of piecesOf(JSON.stringify(input), chars)) {
        say({ tool_calls: [{ index, function: { arguments: piece } }] })
      }
    }
  }
  say({}, typeof reply === 'string' ? 'stop' : 'tool_calls')
  res.end('data: [DONE]\n\n')
}
