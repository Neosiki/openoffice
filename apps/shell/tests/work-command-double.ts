import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCliRunner, type CliRunner, type CliRunOutcome } from '../src/main/mcp/cli-runner'
import type { DocumentWriter, MakeDeps } from '../src/main/projects/work/types'
import { realCliRunner } from './mcp/real-cli'

/** What the tests of the writers that build with the bundled command share. */

export interface CommandCall {
  args: string[]
  /** The JSON of the file given with --from, --ops or --spec, read before the folder goes away */
  input: unknown
  signal?: AbortSignal
}

export type Answer = Record<string, unknown> | { error: string } | 'crash' | undefined

/** `answer` gives the detail of a run; nothing means it went well with nothing to say */
export function scriptedCommand(answer: (call: CommandCall) => Answer | Promise<Answer>) {
  const calls: CommandCall[] = []
  const cli: CliRunner = {
    async run(args, options): Promise<CliRunOutcome> {
      const at = args.findIndex((arg) => ['--from', '--ops', '--spec'].includes(arg))
      const call: CommandCall = {
        args,
        input: at < 0 ? undefined : JSON.parse(readFileSync(args[at + 1]!, 'utf8')),
        ...(options?.signal ? { signal: options.signal } : {}),
      }
      calls.push(call)
      const result = await answer(call)
      if (result === 'crash')
        return { ok: false, code: -1, stdout: '', stderr: `at ${args.at(-1)}\ngenoffice timed out` }
      if (result && 'error' in result && typeof result.error === 'string')
        return {
          ok: false,
          code: 1,
          json: { status: 'error', command: args[0]!, code: 1, message: result.error },
          stdout: '',
          stderr: '',
        }
      const out = args.indexOf('--out')
      if (out >= 0) writeFileSync(args[out + 1]!, `made by ${args[0]}`)
      return {
        ok: true,
        code: 0,
        json: { status: 'ok', command: args[0]!, summary: '', detail: result ?? {} },
        stdout: '',
        stderr: '',
      }
    },
  }
  return { cli, calls }
}

export function commandDeps(cli: CliRunner) {
  const folders: string[] = []
  const deps: MakeDeps = {
    cli,
    docxFromMarkdown: () => Promise.reject(new Error('not used')),
    hangulFromDocx: () => Promise.reject(new Error('not used')),
    async withTempDir(make) {
      const dir = await mkdtemp(join(tmpdir(), 'work-writer-'))
      folders.push(dir)
      try {
        return await make(dir)
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    },
    alone: (make) => make(),
  }
  return { deps, folders }
}

const BUNDLE = join(import.meta.dirname, '../../../packages/cli/dist/genoffice.cjs')

/** The bundled command as the app runs it, or the same command in this process before a build */
export const realCommand = (): CliRunner =>
  existsSync(BUNDLE)
    ? createCliRunner({
        executable: process.execPath,
        entry: BUNDLE,
        env: { GENOFFICE_AUDIT_LOG: 'off' },
      })
    : realCliRunner()

export const caller =
  (writer: DocumentWriter) =>
  (name: string, input: Record<string, unknown>, signal?: AbortSignal) =>
    writer.execute({ id: 'c', name, input }, signal)
