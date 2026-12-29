import { existsSync, readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { RequestedDocument } from '@genoffice/project-store/work-api'

/**
 * An agent program for the walks (project-work.spec.ts): a script that answers the app the way
 * GitHub Copilot's command line does (packages/ai-provider/tests/copilot.test.ts), laid out as
 * npm installs that one. It reaches nothing but the app that started it.
 */

const SCRIPT = String.raw`
const { appendFileSync, existsSync, readFileSync } = require('node:fs')
const { createInterface } = require('node:readline')
const { join } = require('node:path')
const root = __dirname
const json = (name) => JSON.parse(readFileSync(join(root, name), 'utf8'))
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function headless() {
  const answers = {
    'auth.getStatus': { isAuthenticated: true, authType: 'user', login: 'someone' },
    'account.getQuota': { quotaSnapshots: { chat: { overageAllowedWithExhaustedQuota: false } } },
    'models.list': { models: [] },
  }
  let buffer = Buffer.alloc(0)
  process.stdin.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk])
    for (;;) {
      const head = buffer.indexOf('\r\n\r\n')
      if (head < 0) return
      const length = Number(/Content-Length: (\d+)/.exec(buffer.toString('latin1', 0, head))[1])
      if (buffer.length < head + 4 + length) return
      const { id, method } = JSON.parse(buffer.toString('utf8', head + 4, head + 4 + length))
      buffer = buffer.subarray(head + 4 + length)
      const body = JSON.stringify({ jsonrpc: '2.0', id, result: answers[method] })
      process.stdout.write('Content-Length: ' + Buffer.byteLength(body) + '\r\n\r\n' + body)
    }
  })
}

function agent() {
  const home = process.env.COPILOT_HOME
  const send = (message) =>
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')
  const update = (fields) =>
    send({ method: 'session/update', params: { sessionId: 's', update: fields } })
  let allowed
  let calls = 0
  const { url, headers, tools } = JSON.parse(readFileSync(join(home, 'mcp-config.json'), 'utf8'))
    .mcpServers.ieumoffice_panel
  const isDocument = tools.includes('write_document')
  appendFileSync(join(root, 'runs.txt'), JSON.stringify({ pid: process.pid, isDocument }) + '\n')

  async function use(name, args) {
    const toolCallId = 'c' + ++calls
    const title = 'ieumoffice_panel-' + name
    update({ sessionUpdate: 'tool_call', toolCallId, title, status: 'pending' })
    await new Promise((resolve) => {
      allowed = resolve
      const options = [
        { optionId: 'yes', kind: 'allow_once' },
        { optionId: 'no', kind: 'reject_once' },
      ]
      const params = { sessionId: 's', toolCall: { toolCallId, title: name }, options }
      send({ id: 900 + calls, method: 'session/request_permission', params })
    })
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({
        ...{ jsonrpc: '2.0', id: calls, method: 'tools/call' },
        params: { name, arguments: args },
      }),
    })
    return (await response.json()).result.content[0].text
  }

  async function turn() {
    if (!isDocument) {
      await use('project_make_documents', json('talk.json'))
      return 'Handed over.'
    }
    const prompt = readFileSync(join(home, 'copilot-instructions.md'), 'utf8')
    const answered = /<work-answers>([\s\S]*?)<\/work-answers>/.exec(prompt)
    const asks = existsSync(join(root, 'question.json')) && !answered
    const text = asks ? await use('ask_questions', json('question.json')) : answered ? answered[1] : ''
    while (existsSync(join(root, 'hold'))) await pause(50)
    await use('write_document', { content: '# Made\n\n' + text, more: false })
    return 'Made.'
  }

  createInterface({ input: process.stdin }).on('line', async (line) => {
    const { id, method } = JSON.parse(line)
    if (!method) return allowed()
    if (method === 'session/new') {
      return send({ id, result: { sessionId: 's', configOptions: [] } })
    }
    if (method !== 'session/prompt') return id !== undefined && send({ id, result: {} })
    const text = await turn()
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } })
    send({ id, result: { stopReason: 'end_turn' } })
  })
}

process.stdin.on('end', () => process.exit(0))
if (process.argv.includes('--version')) {
  process.stdout.write('1.0.129\n')
  process.exit(0)
} else if (process.argv.includes('--headless')) headless()
else agent()
`

export class FakeProgram {
  /** The folder of its script */
  readonly root: string

  /** `dir` goes in front of everything else in the PATH of the app */
  constructor(readonly dir: string) {
    this.root = join(dir, 'node_modules', '@github', 'copilot')
  }

  async install(): Promise<void> {
    await mkdir(this.root, { recursive: true })
    await writeFile(join(this.root, 'npm-loader.js'), SCRIPT)
    await writeFile(join(this.dir, 'copilot.cmd'), '@rem found by its place: npm-loader.js\r\n')
  }

  /** What it hands over in the conversation, and what it asks about each document first */
  async plays(documents: RequestedDocument[], question?: object): Promise<void> {
    await writeFile(join(this.root, 'talk.json'), JSON.stringify({ documents }))
    if (question) await writeFile(join(this.root, 'question.json'), JSON.stringify(question))
  }

  /** While this file is there, it writes nothing */
  get hold(): string {
    return join(this.root, 'hold')
  }

  /** The programs that write a document and are there now */
  writing(): number[] {
    const path = join(this.root, 'runs.txt')
    if (!existsSync(path)) return []
    const runs = readFileSync(path, 'utf8').trim().split('\n')
    return runs
      .map((run) => JSON.parse(run) as { pid: number; isDocument: boolean })
      .flatMap(({ pid, isDocument }) => (isDocument && isThere(pid) ? [pid] : []))
  }
}

function isThere(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
