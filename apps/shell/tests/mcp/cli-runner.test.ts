import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  cliErrorMessage,
  createCliRunner,
  MAX_CLI_OUTPUT_BYTES,
} from '../../src/main/mcp/cli-runner'
import { markdownDocxViaCli } from '../../src/main/mcp/headless-cli'

function script(body: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'genoffice-cli-runner-'))
  const file = join(dir, 'child.js')
  writeFileSync(file, body)
  return file
}

describe('createCliRunner output cap', () => {
  it('kills a flooding child and bounds the buffered output', async () => {
    const runner = createCliRunner({
      executable: process.execPath,
      entry: script(
        `process.stdout.write('x'.repeat(${MAX_CLI_OUTPUT_BYTES + 1024 * 1024})); setInterval(() => {}, 1000)`,
      ),
    })
    const start = Date.now()
    const outcome = await runner.run(['ignored-arg'], { timeoutMs: 60_000 })
    expect(Date.now() - start).toBeLessThan(60_000)
    expect(outcome.ok).toBe(false)
    expect(outcome.stdout.length + outcome.stderr.length).toBeLessThanOrEqual(
      MAX_CLI_OUTPUT_BYTES + 2000,
    )
    expect(outcome.stderr).toContain('truncated')
    expect(cliErrorMessage(outcome)).toContain('ieumoffice failed')
  }, 60_000)

  it('passes normal runs through uncapped', async () => {
    const runner = createCliRunner({
      executable: process.execPath,
      entry: script(`console.log(JSON.stringify({ status: 'ok', command: 'x', summary: 'fine' }))`),
    })
    const outcome = await runner.run(['ignored-arg'])
    expect(outcome.ok).toBe(true)
    expect(outcome.json).toMatchObject({ status: 'ok' })
  }, 30_000)
})

describe('createCliRunner stop', () => {
  it('ends the child when the signal is aborted, and starts none after that', async () => {
    const pidFile = join(mkdtempSync(join(tmpdir(), 'genoffice-cli-runner-')), 'pid')
    const runner = createCliRunner({
      executable: process.execPath,
      entry: script(
        `require('fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000)`,
      ),
    })
    const stop = new AbortController()
    const run = runner.run([], { signal: stop.signal })
    await vi.waitFor(() => expect(readFileSync(pidFile, 'utf8')).not.toBe(''), { timeout: 20_000 })
    stop.abort()
    expect(await run).toMatchObject({ ok: false, code: -1 })
    const pid = Number(readFileSync(pidFile, 'utf8'))
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), { timeout: 10_000 })

    rmSync(pidFile)
    expect((await runner.run([], { signal: stop.signal })).ok).toBe(false)
    expect(existsSync(pidFile)).toBe(false)
  }, 40_000)
})

describe('markdownDocxViaCli', () => {
  it('ends the command when it is stopped, and leaves no folder behind', async () => {
    const stop = new AbortController()
    let input = ''
    const runner = createCliRunner({
      executable: process.execPath,
      entry: script('setInterval(() => {}, 1000)'),
    })
    const making = markdownDocxViaCli(
      {
        run: (args, options) => {
          input = args[args.indexOf('--from') + 1]!
          setTimeout(() => stop.abort(), 300)
          return runner.run(args, options)
        },
      },
      '# A',
      stop.signal,
    )
    await expect(making).rejects.toThrow('stopped')
    expect(existsSync(input)).toBe(false)
  }, 30_000)
})
