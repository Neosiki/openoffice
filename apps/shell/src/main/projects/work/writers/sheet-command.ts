import { readFile, writeFile } from 'node:fs/promises'
import type { RunSheet } from '../../bundle/revise/sheet-ops'
import type { MakeDeps } from '../types'
import { CommandFailed, listOf, withCommand, type Command } from './command'

/** Rows of a large sheet take the command some seconds each */
const TIMEOUT_MS = 300_000

const BOOK = 'book.xlsx'
const DRAFT = 'draft.xlsx'

/**
 * The command keeps the old value of a formula that gives an error now, because its engine
 * does not know every function. It says so only here. Null: it cannot read the workbook.
 */
async function brokenIn(command: Command, name: string): Promise<string[] | null> {
  const out = command.path('checked.xlsx')
  try {
    const { detail } = await command.run(
      ['sheet', 'recalc', command.path(name), '--out', out, '--force'],
      TIMEOUT_MS,
    )
    return listOf(detail?.disagreed).map(String)
  } catch (error) {
    if (error instanceof CommandFailed) return null
    throw error
  }
}

/**
 * The part of changing a workbook that the bundled command does: the rows in one run, the cells
 * in another, which takes thousands of them at once. It gets no path, picture or address from
 * the AI and writes over nothing but its own copy. What it gives is checked by the one who asked.
 */
export function sheetCommand(deps: Pick<MakeDeps, 'cli' | 'withTempDir' | 'alone'>): RunSheet {
  const apply = async (command: Command, option: '--ops' | '--cells', list: readonly unknown[]) => {
    if (list.length === 0) return
    const file = command.path(`${option.slice(2)}.json`)
    await writeFile(file, JSON.stringify(list), 'utf8')
    await command.run(['sheet', 'apply', command.path(BOOK), option, file], TIMEOUT_MS)
  }
  return async (draft, { first, rows, cells }, signal) => {
    try {
      return await withCommand(deps, signal, async (command) => {
        await Promise.all([BOOK, DRAFT].map((name) => writeFile(command.path(name), draft)))
        await apply(command, '--cells', first)
        await apply(command, '--ops', rows)
        await apply(command, '--cells', cells)
        const broken = await brokenIn(command, BOOK)
        const brokenBefore = broken?.length ? await brokenIn(command, DRAFT) : []
        const bytes = new Uint8Array(await readFile(command.path(BOOK)))
        return {
          bytes,
          broken: broken ?? [],
          brokenBefore: brokenBefore ?? [],
          worksOut: broken !== null,
        }
      })
    } catch (error) {
      if (error instanceof CommandFailed) return { problem: error.message }
      throw error
    }
  }
}
