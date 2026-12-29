import { describe, expect, it, vi } from 'vitest'

import { createTypingFirst, endsTyping } from '../src/renderer/ribbon-typing'

describe('a ribbon command while a cell is typed in', () => {
  it('ends the typing unless it works inside the editor or leaves the cells alone', () => {
    for (const command of [
      'align:center',
      'valign:top',
      'wrap',
      'indent-step:1',
      'fill:#fff2cc',
      'border:all:#000000',
      'underline:double',
      'bold:on',
      'merge:center',
      'format:0%',
      'insert-row-here',
      'delete-row-here',
      'paste-special:value',
      'some-later-command',
    ]) {
      expect(endsTyping(command), command).toBe(true)
    }
    for (const command of [
      'bold',
      'underline',
      'font-size:20',
      'font-color:#c00000',
      'superscript',
      'copy',
      'paste',
      'undo',
      'find',
      'zoom:150',
      'zoom-in',
      'toggle-gridlines',
      'calculate-now',
    ]) {
      expect(endsTyping(command), command).toBe(false)
    }
  })

  function setup(accepted: boolean) {
    const log: string[] = []
    let typing = true
    const commit = vi.fn(async () => {
      typing = false
      await Promise.resolve()
      log.push('text')
      return accepted
    })
    const first = createTypingFirst(() => typing, commit)
    return { log, commit, press: (command: string) => first(command, () => log.push(command)) }
  }

  it('puts the text in first, once, and keeps the commands in order', async () => {
    const { log, commit, press } = setup(true)
    press('bold')
    expect(log).toEqual(['bold'])
    // Format Cells sends one after another
    press('align:center')
    press('wrap')
    await vi.waitFor(() => expect(log).toEqual(['bold', 'text', 'align:center', 'wrap']))
    press('fill:none')
    expect(log.at(-1)).toBe('fill:none')
    expect(commit).toHaveBeenCalledTimes(1)
  })

  it('does not run when the cell keeps its editor open', async () => {
    const { log, press } = setup(false)
    press('delete-row-here')
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(log).toEqual(['text'])
  })
})
