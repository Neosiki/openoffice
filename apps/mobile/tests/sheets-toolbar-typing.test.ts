// A toolbar command while a cell is open for typing (its sheet was open before): the text goes into
// its cell first. Univer lays the stored cell over the open editor when the cell changes.
import { afterEach, describe, expect, it } from 'vitest'
import { createToolbarCommands } from '../src/renderer/editors/sheets/toolbar/runRibbon'
import { closeEditors, startEditor } from './helpers/sheetsPhoneEditor'

afterEach(closeEditors)

const CENTER = 2

async function start() {
  const app = await startEditor()
  const { grid, sheet } = app
  const toolbar = createToolbarCommands({
    runtime: grid.runtime,
    lazyWorkbookRef: grid.lazyWorkbookRef,
    setMessage: () => undefined,
    setPendingEdits: () => undefined,
    onFullLoadPrompt: () => undefined,
    held: grid.isBusy,
    commitTyping: () => grid.commitTyping(),
  })
  const align = (a1: string) => sheet.getRange(a1).getCellStyleData()?.ht ?? null
  return { ...app, toolbar, align }
}

describe('a toolbar command while a cell is typed in', () => {
  it('works on the cell with its new text, and stays there', async () => {
    const app = await start()
    app.select('A2')
    expect(app.typing(1, '7')).toBe(true)
    app.toolbar.run('align:center')
    await expect.poll(() => app.align('A2')).toBe(CENTER)
    expect(app.value(1, 0)).toBe(7)
    expect(app.editing()).toBe(false)
    expect(app.align('A3')).toBeNull()
  }, 60_000)

  it('does nothing when the cell refuses the text, which stays in the editor', async () => {
    const app = await start()
    app.select('A2')
    // the rule takes 1 to 10
    app.typing(1, '99')
    app.toolbar.run('align:center')
    await expect.poll(() => app.notices.length).toBeGreaterThan(0)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(app.align('A2')).toBeNull()
    expect(app.editing()).toBe(true)
    expect(app.textOf()).toBe('99')
  }, 60_000)

  it('leaves the editor open when the command does not touch the cells', async () => {
    const app = await start()
    app.select('A2')
    app.typing(1, '7')
    app.toolbar.run('calculate-now')
    expect(app.editing()).toBe(true)
  }, 60_000)
})
