import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkMcpServer } from '../src/main/mcp-check'

/**
 * Settings → Integrations "check the connection": the same command an AI app
 * would start, the stdio handshake, the tool list, and the process stopped.
 * The server here is a few lines of Node standing in for `ieumoffice mcp`.
 */
let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'mcp-check-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function server(body: string): string {
  const file = join(dir, 'server.cjs')
  writeFileSync(
    file,
    `const rl = require('node:readline').createInterface({ input: process.stdin })
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n')
rl.on('line', (line) => { const msg = JSON.parse(line); ${body} })
`,
  )
  return file
}

describe('checkMcpServer', () => {
  it('counts the tools of a server that answers, passing the entry env along', async () => {
    const file = server(`
      if (msg.method === 'initialize') send({ id: msg.id, result: { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'x', version: '1' } } })
      if (msg.method === 'tools/list') send({ id: msg.id, result: { tools: process.env.CHECK_ENV === 'yes' ? [{ name: 'a' }, { name: 'b' }] : [] } })
    `)
    const r = await checkMcpServer({
      command: process.execPath,
      args: [file],
      env: { CHECK_ENV: 'yes' },
    })
    expect(r).toEqual({ ok: true, tools: 2 })
  })

  it('reports a server that exits, with its last error line', async () => {
    const file = join(dir, 'dies.cjs')
    writeFileSync(file, "process.stderr.write('cannot find the bundle\\n'); process.exit(3)")
    const r = await checkMcpServer({ command: process.execPath, args: [file] })
    expect(r).toEqual({ ok: false, error: 'exited', detail: 'cannot find the bundle' })
  })

  it('reports a program that cannot start', async () => {
    const r = await checkMcpServer({ command: join(dir, 'missing-program'), args: [] })
    expect(r.ok).toBe(false)
    expect(r.ok === false && r.error).toBe('start')
  })

  it('gives up on a server that never answers', async () => {
    const file = server('')
    const r = await checkMcpServer({ command: process.execPath, args: [file] }, { timeoutMs: 800 })
    expect(r).toEqual({ ok: false, error: 'timeout' })
  })
})
