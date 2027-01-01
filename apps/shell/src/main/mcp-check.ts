import { spawn } from 'node:child_process'
import type { McpLaunch } from '@genoffice/cli/mcp-launch'
import type { McpCheckResult } from '../shared/integrations-api'

/**
 * Settings → Integrations "check the connection": start the MCP server exactly
 * as a registered AI app would (same command, arguments and env, no shell),
 * do the stdio handshake, ask for the tool list and stop it. This proves the
 * entry the app wrote starts a working server; it does not reach the AI app.
 */
export function checkMcpServer(
  launch: McpLaunch,
  opts: { timeoutMs?: number; clientVersion?: string } = {},
): Promise<McpCheckResult> {
  return new Promise((resolveResult) => {
    let done = false
    let stdout = ''
    let stderr = ''
    const child = spawn(launch.command, launch.args, {
      env: { ...process.env, ...(launch.env ?? {}) },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      shell: false,
    })
    const finish = (result: McpCheckResult) => {
      if (done) return
      done = true
      clearTimeout(timer)
      child.stdout?.removeAllListeners()
      try {
        child.stdin?.end()
      } catch {
        // already closed
      }
      if (child.exitCode === null) child.kill()
      resolveResult(result)
    }
    const timer = setTimeout(
      () => finish({ ok: false, error: 'timeout' }),
      opts.timeoutMs ?? 30_000,
    )
    const send = (msg: Record<string, unknown>) => {
      child.stdin?.write(`${JSON.stringify({ jsonrpc: '2.0', ...msg })}\n`)
    }
    // a server that died before reading makes the write fail; `exit` reports it
    child.stdin?.on('error', () => {})
    child.on('error', (err) => finish({ ok: false, error: 'start', detail: err.message }))
    child.on('exit', (code) =>
      finish({
        ok: false,
        error: 'exited',
        detail: (stderr.trim().split('\n').pop() ?? '') || `exit code ${code}`,
      }),
    )
    child.stderr?.on('data', (b: Buffer) => {
      stderr = (stderr + b.toString('utf8')).slice(-4000)
    })
    child.stdout?.on('data', (b: Buffer) => {
      stdout += b.toString('utf8')
      let nl: number
      while ((nl = stdout.indexOf('\n')) >= 0) {
        const line = stdout.slice(0, nl).trim()
        stdout = stdout.slice(nl + 1)
        if (!line) continue
        let msg: { id?: unknown; result?: { tools?: unknown[] }; error?: { message?: string } }
        try {
          msg = JSON.parse(line)
        } catch {
          continue
        }
        if (msg.error) {
          finish({ ok: false, error: 'protocol', detail: String(msg.error.message ?? '') })
        } else if (msg.id === 1) {
          send({ method: 'notifications/initialized' })
          send({ id: 2, method: 'tools/list', params: {} })
        } else if (msg.id === 2) {
          const tools = Array.isArray(msg.result?.tools) ? msg.result.tools.length : 0
          finish(tools > 0 ? { ok: true, tools } : { ok: false, error: 'protocol' })
        }
      }
    })
    send({
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'settings-check', version: opts.clientVersion ?? '0' },
      },
    })
  })
}
